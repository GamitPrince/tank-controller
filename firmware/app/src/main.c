/*
 * Tank-AI FRDM-MCXN947 firmware entry point (S-060, S-061).
 *
 * Starts acquisition and logging after hardware initialisation, with or
 * without a network (decided 26 Nov 2026), reads the contacts from the board's
 * pins (S-170), the PT100s from their converters (S-172) and the 4-20 mA loops
 * from the AD4111 (S-175) where it describes them, then sends the log to the
 * broker over MQTT and TLS (S-164), or on a board without that to the ESP32 over
 * the devicetree's chosen tank,esp32-uart; see tank_app.h. The flash log's
 * partition is the chosen tank,log-partition.
 * Without a device ID, a broker or usable certificates the records are still
 * logged, just not sent.
 */

#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>
#include <zephyr/random/random.h>
#include <zephyr/storage/flash_map.h>

#include "device_id.h"
#ifdef CONFIG_TANK_DIGITAL_INPUTS
#include "digital_inputs.h"
#endif
#ifdef CONFIG_TANK_DEVICE_KEY
#include "device_key.h"
#endif
#ifdef CONFIG_TANK_DEVICE_CERTS
#include <zephyr/storage/flash_map.h>

#include "device_certs.h"
#endif
#ifdef CONFIG_TANK_LOOP_INPUTS
#include "ad4111_spi.h"
#endif
#ifdef CONFIG_TANK_PT100_INPUTS
#include "max31865_spi.h"
#endif
#ifdef CONFIG_TANK_MQTT_UPLINK
#include "mqtt_publisher.h"
#include "mqtt_tls.h"
#endif
#include "tank_app.h"

LOG_MODULE_REGISTER(tank_main);

#define LOG_PARTITION DT_CHOSEN(tank_log_partition)

/* The ESP32 UART, or NULL on a board that has none or sends over MQTT itself. */
#ifdef CONFIG_TANK_MQTT_UPLINK
#define ESP32_UART NULL
#else
#define ESP32_UART                                                                                 \
	COND_CODE_1(DT_HAS_CHOSEN(tank_esp32_uart), (DEVICE_DT_GET(DT_CHOSEN(tank_esp32_uart))),   \
		    (NULL))
#endif

/* Reads a contact's pin, or NULL on a board that has none. */
#ifdef CONFIG_TANK_DIGITAL_INPUTS
#define SAMPLE_CONTACT tank_digital_inputs_sample
#else
#define SAMPLE_CONTACT NULL
#endif

/* Measures with the PT100 converters, or NULL on a board that has none. */
#ifdef CONFIG_TANK_PT100_INPUTS
#define MEASURE_TEMPERATURES tank_max31865_spi_round
#else
#define MEASURE_TEMPERATURES NULL
#endif

/* Measures the 4-20 mA loops, or NULL on a board that has none. */
#ifdef CONFIG_TANK_LOOP_INPUTS
#define MEASURE_LOOPS tank_ad4111_spi_round
#else
#define MEASURE_LOOPS NULL
#endif

/* One consolidated record per second (decided 26 Nov 2026). */
#define SCAN_PERIOD_MS 1000U
/* The response target of the digital inputs (decided 26 Nov 2026). */
#define CONTACT_PERIOD_MS 10U
/* The 4-20 mA inputs (ADR-0003 amendment 4). */
#define LOOP_PERIOD_MS 100U
_Static_assert(TANK_LEVEL_SWITCH_CLEAR_HOLD_MS > SCAN_PERIOD_MS,
	       "a short alarm would be missing from the records (S-171)");
/* Two clock syncs further apart than this raise the warning (P1-15). */
#define CLOCK_AGREEMENT_LIMIT_MS 1000U
/* Erase sector of the W25Q64 and of native_sim's simulated flash. */
#define LOG_SECTOR_SIZE 4096U
/* S-039: a full scan every 60, the delivered position persisted every 60 acks. */
#define LOG_FULL_INTERVAL 60U
#define LOG_ACK_PERSIST_INTERVAL 60U
/*
 * Poll every 5 s when caught up, so a frame holds five one-second records
 * (decided 26 Nov 2026, S-063); every 5 s while the link is down (S-049).
 */
#define UPLINK_IDLE_MS 5000U
#define UPLINK_RETRY_MS 5000U
/* How often the progress lines come (S-158): often enough to watch at the
 * bench, rare enough not to bury the boot and delivery lines.
 */
#define PROGRESS_INTERVAL_MS 30000U

static const struct tank_uplink_service_config uplink_cfg = {
    .idle_ms = UPLINK_IDLE_MS, .retry_ms = UPLINK_RETRY_MS, .full_batch = TANK_UPLINK_BATCH_MAX};

static struct tank_app app;
static char device_id[TANK_DEVICE_ID_BUF_LEN];

#ifdef CONFIG_TANK_PROVISIONING_CSR
static void print_csr(void)
{
	static char pem[TANK_DEVICE_KEY_CSR_MAX];
	int err = tank_device_key_csr(device_id, pem, sizeof(pem));

	if (err != 0) {
		LOG_ERR("no certificate request (%d)", err);
		return;
	}
	printk("%s\n", pem);
}
#endif

#ifdef CONFIG_TANK_MQTT_UPLINK
static void start_mqtt_uplink(const struct tank_device_certs *certs)
{
	static struct tank_mqtt_tls tls;
	static struct tank_mqtt_publisher publisher;
	const struct tank_mqtt_tls_config cfg = {.host = CONFIG_TANK_MQTT_BROKER_HOST,
						 .port = CONFIG_TANK_MQTT_BROKER_PORT,
						 .dev_id = device_id,
						 .certs = certs};
	int err;

	if (sizeof(CONFIG_TANK_MQTT_BROKER_HOST) == sizeof("")) {
		LOG_WRN("no broker set: records are logged, none sent");
		return;
	}
	err = tank_mqtt_tls_init(&tls, &cfg);
	if (err == 0) {
		err = tank_mqtt_publisher_init(&publisher, device_id, TANK_MQTT_PUBACK_TIMEOUT_MS,
					       tank_mqtt_tls_ops(), &tls);
	}
	if (err == 0) {
		err =
		    tank_app_start_uplink(&app, tank_mqtt_publisher_send, &publisher, &uplink_cfg);
	}
	if (err != 0) {
		LOG_ERR("no uplink (%d): records are logged, none sent", err);
	}
}
#endif

#ifdef CONFIG_TANK_DEVICE_CERTS
#define CERT_PARTITION DT_CHOSEN(tank_cert_partition)

static void use_device_certs(void)
{
	static struct tank_device_certs certs;
	int err = tank_device_certs_load(PARTITION_NODE_DEVICE(CERT_PARTITION),
					 PARTITION_NODE_OFFSET(CERT_PARTITION),
					 PARTITION_NODE_SIZE(CERT_PARTITION), device_id, &certs);

	if (err != 0) {
		LOG_ERR("device certificates not usable (%d): %s", err,
			tank_device_certs_reason(err));
		return;
	}
	LOG_INF("device certificates usable");
#ifdef CONFIG_TANK_MQTT_UPLINK
	start_mqtt_uplink(&certs);
#endif
}
#endif

#ifdef CONFIG_TANK_DEVICE_KEY
/* A failure here leaves scanning and logging as they are. */
static void prepare_device_key(void)
{
	bool made;
	int err = tank_device_key_prepare(&made);

	if (err != 0) {
		LOG_ERR("device key not usable (%d); no new one was made", err);
		return;
	}
	LOG_INF("device key %s", made ? "made" : "found");
#ifdef CONFIG_TANK_PROVISIONING_CSR
	print_csr();
#endif
#ifdef CONFIG_TANK_DEVICE_CERTS
	use_device_certs();
#endif
}
#endif

static void prepare_contacts(void)
{
#ifdef CONFIG_TANK_DIGITAL_INPUTS
	int err = tank_digital_inputs_init();

	if (err != 0) {
		LOG_ERR("not every contact has a usable pin (%d)", err);
	}
#endif
}

int main(void)
{
	uint8_t boot_id[TANK_BOOT_ID_LEN];
	const bool have_id = (tank_device_id_read(device_id, sizeof(device_id)) == 0);
	const struct tank_app_config cfg = {
	    .boot_id = boot_id,
	    .log =
		{
		    .flash = PARTITION_NODE_DEVICE(LOG_PARTITION),
		    .offset = PARTITION_NODE_OFFSET(LOG_PARTITION),
		    .size = PARTITION_NODE_SIZE(LOG_PARTITION),
		    .sector_size = LOG_SECTOR_SIZE,
		    .full_interval = LOG_FULL_INTERVAL,
		    .ack_persist_interval = LOG_ACK_PERSIST_INTERVAL,
		},
	    .scan_period_ms = SCAN_PERIOD_MS,
	    .clock_agreement_limit_ms = CLOCK_AGREEMENT_LIMIT_MS,
	    .sample_contact = SAMPLE_CONTACT,
	    .contact_period_ms = CONTACT_PERIOD_MS,
	    .measure_temperatures = MEASURE_TEMPERATURES,
	    .measure_loops = MEASURE_LOOPS,
	    .loop_period_ms = LOOP_PERIOD_MS,
	    .esp32_uart = have_id ? ESP32_UART : NULL,
	    .device_id = have_id ? device_id : NULL,
	    .uplink = uplink_cfg,
	};

	int err;

	sys_rand_get(boot_id, sizeof(boot_id));
	/* The device ID is the MCU UID and is not the ESP32's provisioned
	 * topic ID; the bench needs to see both to tell them apart (S-149).
	 */
	if (have_id) {
		LOG_INF("device id %s", device_id);
	} else {
		LOG_WRN("no factory device id: records are logged, none forwarded");
	}
	LOG_INF("log partition %s, scan period %u ms", DT_NODE_FULL_NAME(LOG_PARTITION),
		SCAN_PERIOD_MS);
	prepare_contacts();
	err = tank_app_start(&app, &cfg);
	if (err != 0) {
		LOG_ERR("application did not start (%d)", err);
		return err;
	}
	LOG_INF("application running");
#ifdef CONFIG_TANK_DEVICE_KEY
	prepare_device_key();
#endif
	while (true) {
		k_sleep(K_MSEC(PROGRESS_INTERVAL_MS));
		tank_app_log_progress(&app);
	}
	return 0;
}
