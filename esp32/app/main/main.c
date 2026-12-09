/*
 * Tank-AI ESP32-S3 application (S-148).
 *
 * The comms helper: it owns no plant data. A batch the FRDM sends over the
 * UART link is published as one QoS 1 MQTT message on tank/{device_id}/records
 * and is confirmed back to the FRDM only after the broker's PUBACK (S-064,
 * ADR-0004 decisions 3 to 7). Nothing here subscribes to anything, and nothing
 * commands the FRDM or the plant: the device is send-only (AGENTS.md section
 * 1).
 *
 * This file is composition only. Every decision it relies on lives in the
 * host-tested components (link_endpoint, publisher, iot-glue); the ESP-IDF
 * calls live behind TANK_IOT_ESPIDF in those components' wrappers.
 */

#include <errno.h>
#include <string.h>

#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "nvs_flash.h"

#include "iot_glue.h"
#include "iot_glue_espidf.h"
#include "link_endpoint.h"
#include "link_uart_espidf.h"
#include "publisher.h"

/* Wi-Fi has this long to bring an address up before the app reports failure. */
#define TANK_WIFI_WAIT_MS 30000U
/* One UART read; a batch frame is larger, so the loop makes several passes. */
#define TANK_UART_CHUNK 256U
#define TANK_UART_WAIT_MS 100U
/* How often the failover tick and the counters are logged. */
#define TANK_TICK_LOG_MS 10000U

static const char *TAG = "tank_app";

static struct tank_iot_state iot;
static struct tank_link_endpoint endpoint;
static struct tank_publisher publisher;
/* The UART task and the MQTT task both reach the publisher. */
static SemaphoreHandle_t lock;

static void take(void)
{
	(void)xSemaphoreTake(lock, portMAX_DELAY);
}

static void give(void)
{
	(void)xSemaphoreGive(lock);
}

/* The broker acknowledged a message: confirm the record it carried. */
static void on_puback(void *ctx, int msg_id)
{
	take();
	(void)tank_publisher_on_puback(ctx, msg_id);
	give();
}

static int setup_link(void)
{
	struct tank_publisher_config pub_cfg = {
	    .device_id = tank_iot_espidf_device_id(),
	    .publish_fn = tank_iot_publish_fn(&iot),
	    .mqtt_ctx = NULL,
	    .endpoint = &endpoint,
	};
	int err;

	err = tank_link_uart_init();
	if (err != 0) {
		ESP_LOGE(TAG, "link UART would not start (%d)", err);
		return err;
	}
	/* The endpoint hands each new RECORD straight to the publisher. */
	err = tank_link_endpoint_init(&endpoint, tank_publisher_on_record, tank_link_uart_write,
				      &publisher);
	if (err != 0) {
		return err;
	}
	err = tank_publisher_init(&publisher, &pub_cfg);
	if (err != 0) {
		ESP_LOGE(TAG, "publisher rejected the provisioning (%d)", err);
		return err;
	}
	ESP_LOGI(TAG, "publishing to %s", tank_publisher_topic(&publisher));
	return 0;
}

static int setup_network(void)
{
	int err;

	err = tank_iot_espidf_wifi_start();
	if (err != 0) {
		return err;
	}
	err = tank_iot_espidf_wifi_wait(TANK_WIFI_WAIT_MS);
	if (err != 0) {
		ESP_LOGE(TAG, "no Wi-Fi address after %u ms", (unsigned)TANK_WIFI_WAIT_MS);
		return err;
	}
	return tank_iot_espidf_mqtt_start();
}

static void log_progress(enum tank_iot_net_state path)
{
	const struct tank_publisher_stats *s = tank_publisher_stats(&publisher);
	const struct tank_link_endpoint_stats *l = tank_link_endpoint_stats(&endpoint);

	ESP_LOGI(TAG, "records %u published %u confirmed %u errors %u path %d",
		 (unsigned)l->records, (unsigned)s->published, (unsigned)s->confirmed,
		 (unsigned)s->publish_errors, (int)path);
}

/* Moves UART bytes into the endpoint; everything else follows from there. */
static void pump_link(void)
{
	uint8_t buf[TANK_UART_CHUNK];
	uint32_t since_log = 0U;

	for (;;) {
		int n = tank_link_uart_read(buf, sizeof(buf), TANK_UART_WAIT_MS);

		if (n > 0) {
			take();
			for (int i = 0; i < n; i++) {
				(void)tank_link_endpoint_push(&endpoint, buf[i]);
			}
			give();
		}
		since_log += TANK_UART_WAIT_MS;
		if (since_log >= TANK_TICK_LOG_MS) {
			/* 4G is not wired yet (S-148): this only tracks Wi-Fi. */
			enum tank_iot_net_state path = tank_iot_failover_tick(
			    &iot.failover, false, tank_iot_espidf_wifi_up(), since_log);

			log_progress(path);
			since_log = 0U;
		}
	}
}

void app_main(void)
{
	const struct tank_iot_config iot_cfg = {
	    .mqtt_publish = tank_iot_espidf_publish,
	    .mqtt_ctx = NULL,
	};
	esp_err_t nvs_err = nvs_flash_init();

	if (nvs_err == ESP_ERR_NVS_NO_FREE_PAGES || nvs_err == ESP_ERR_NVS_NEW_VERSION_FOUND) {
		ESP_ERROR_CHECK(nvs_flash_erase());
		nvs_err = nvs_flash_init();
	}
	ESP_ERROR_CHECK(nvs_err);

	lock = xSemaphoreCreateMutex();
	if (lock == NULL) {
		ESP_LOGE(TAG, "out of memory");
		return;
	}
	ESP_ERROR_CHECK(tank_iot_init(&iot, &iot_cfg) == 0 ? ESP_OK : ESP_FAIL);
	if (tank_iot_espidf_provision_load(&iot) != 0) {
		ESP_LOGE(TAG, "not provisioned; nothing is published until NVS is written");
		return;
	}
	if (setup_link() != 0) {
		return;
	}
	tank_iot_espidf_on_puback(on_puback, &publisher);
	if (setup_network() != 0) {
		ESP_LOGE(TAG, "no broker session; the FRDM keeps its records");
		return;
	}
	pump_link();
}
