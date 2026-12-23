/*
 * Tank-AI FRDM-MCXN947 firmware entry point (S-060, S-061).
 *
 * Starts acquisition and logging after hardware initialisation, with or
 * without a network (decided 26 Nov 2026), then forwards the log to the ESP32
 * over the devicetree's chosen tank,esp32-uart; see tank_app.h. The flash
 * log's partition is the chosen tank,log-partition. Without a device ID the
 * records are still logged, just not forwarded.
 */

#include <zephyr/kernel.h>
#include <zephyr/logging/log.h>
#include <zephyr/random/random.h>
#include <zephyr/storage/flash_map.h>

#include "device_id.h"
#ifdef CONFIG_TANK_DEVICE_KEY
#include "device_key.h"
#endif
#ifdef CONFIG_TANK_DEVICE_CERTS
#include <zephyr/storage/flash_map.h>

#include "device_certs.h"
#endif
#include "tank_app.h"

LOG_MODULE_REGISTER(tank_main);

#define LOG_PARTITION DT_CHOSEN(tank_log_partition)

/* The ESP32 UART, or NULL on a board whose devicetree names none. */
#define ESP32_UART                                                                                 \
	COND_CODE_1(DT_HAS_CHOSEN(tank_esp32_uart), (DEVICE_DT_GET(DT_CHOSEN(tank_esp32_uart))),   \
		    (NULL))

/* One consolidated record per second (decided 26 Nov 2026). */
#define SCAN_PERIOD_MS 1000U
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

#ifdef CONFIG_TANK_DEVICE_CERTS
#define CERT_PARTITION DT_CHOSEN(tank_cert_partition)

static void check_device_certs(void)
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
	check_device_certs();
#endif
}
#endif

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
	    .esp32_uart = have_id ? ESP32_UART : NULL,
	    .device_id = have_id ? device_id : NULL,
	    .uplink = {.idle_ms = UPLINK_IDLE_MS,
		       .retry_ms = UPLINK_RETRY_MS,
		       .full_batch = TANK_UPLINK_BATCH_MAX},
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
