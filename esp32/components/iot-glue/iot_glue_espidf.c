/*
 * ESP-IDF networking wrappers for the IoT glue (S-148).
 * See iot_glue_espidf.h. Thin wrappers only: excluded from the host build
 * and the coverage gate (ADR-0006 decision 3).
 */

#include "iot_glue_espidf.h"

#ifdef TANK_IOT_ESPIDF

#include <errno.h>
#include <stdlib.h>
#include <string.h>

#include "esp_event.h"
#include "esp_log.h"
#include "esp_netif.h"
#include "esp_wifi.h"
#include "freertos/FreeRTOS.h"
#include "freertos/event_groups.h"
#include "mqtt_client.h"
#include "nvs.h"

#define TANK_NVS_NAMESPACE "tank"
#define TANK_WIFI_SSID_MAX 32U
#define TANK_WIFI_PASS_MAX 64U
#define TANK_MQTT_URI_MAX 128U
/* Bounded so a wrong password is reported instead of retried forever. */
#define TANK_WIFI_MAX_RETRIES 10
#define TANK_WIFI_CONNECTED_BIT BIT0
#define TANK_WIFI_FAILED_BIT BIT1

static const char *TAG = "tank_iot";

static struct {
	char device_id[TANK_IOT_DEVICE_ID_MAX + 1U];
	char ssid[TANK_WIFI_SSID_MAX + 1U];
	char pass[TANK_WIFI_PASS_MAX + 1U];
	char uri[TANK_MQTT_URI_MAX + 1U];
	char *root_ca;
	char *client_crt;
	char *client_key;
	bool loaded;
} prov;

static EventGroupHandle_t wifi_events;
static int wifi_retries;
static esp_mqtt_client_handle_t mqtt_client;
static tank_iot_puback_fn puback_fn;
static void *puback_ctx;

static int load_str(nvs_handle_t h, const char *key, char *out, size_t cap)
{
	size_t len = cap;

	if (nvs_get_str(h, key, out, &len) != ESP_OK) {
		ESP_LOGE(TAG, "provisioning key '%s' is missing or too long", key);
		return -ENOENT;
	}
	return 0;
}

static int load_pem(nvs_handle_t h, const char *key, char **out)
{
	size_t len = 0U;
	char *buf;

	if (nvs_get_str(h, key, NULL, &len) != ESP_OK || len == 0U) {
		ESP_LOGE(TAG, "provisioning key '%s' is missing", key);
		return -ENOENT;
	}
	buf = malloc(len);
	if (buf == NULL) {
		return -ENOMEM;
	}
	if (nvs_get_str(h, key, buf, &len) != ESP_OK) {
		free(buf);
		return -EIO;
	}
	*out = buf;
	return 0;
}

static void free_pems(void)
{
	free(prov.root_ca);
	free(prov.client_crt);
	free(prov.client_key);
	prov.root_ca = NULL;
	prov.client_crt = NULL;
	prov.client_key = NULL;
}

static int load_all(nvs_handle_t h, struct tank_iot_state *s)
{
	int err;

	err = load_str(h, "device_id", prov.device_id, sizeof(prov.device_id));
	if (err == 0) {
		err = load_str(h, "wifi_ssid", prov.ssid, sizeof(prov.ssid));
	}
	if (err == 0) {
		err = load_str(h, "wifi_pass", prov.pass, sizeof(prov.pass));
	}
	if (err == 0) {
		err = load_str(h, "mqtt_uri", prov.uri, sizeof(prov.uri));
	}
	if (err == 0) {
		err = load_pem(h, "root_ca", &prov.root_ca);
	}
	if (err == 0) {
		err = load_pem(h, "client_crt", &prov.client_crt);
	}
	if (err == 0) {
		err = load_pem(h, "client_key", &prov.client_key);
	}
	if (err != 0) {
		return err;
	}
	err = tank_iot_set_device_id(s, prov.device_id, strlen(prov.device_id));
	if (err != 0) {
		ESP_LOGE(TAG, "provisioned device id is not usable as a topic");
		return err;
	}
	return tank_iot_set_cert(s, (const uint8_t *)prov.client_crt, strlen(prov.client_crt));
}

int tank_iot_espidf_provision_load(struct tank_iot_state *s)
{
	nvs_handle_t h;
	int err;

	if (s == NULL) {
		return -EINVAL;
	}
	if (nvs_open(TANK_NVS_NAMESPACE, NVS_READONLY, &h) != ESP_OK) {
		ESP_LOGE(TAG, "NVS namespace '%s' is not provisioned", TANK_NVS_NAMESPACE);
		return -ENOENT;
	}
	err = load_all(h, s);
	nvs_close(h);
	if (err != 0) {
		/* A partial load keeps nothing: the board is not provisioned. */
		free_pems();
		return err;
	}
	prov.loaded = true;
	ESP_LOGI(TAG, "provisioned as '%s'", prov.device_id);
	return 0;
}

const char *tank_iot_espidf_device_id(void)
{
	return prov.loaded ? prov.device_id : NULL;
}

static void wifi_handler(void *arg, esp_event_base_t base, int32_t id, void *data)
{
	(void)arg;
	(void)data;

	if (base == WIFI_EVENT && id == WIFI_EVENT_STA_START) {
		(void)esp_wifi_connect();
	} else if (base == WIFI_EVENT && id == WIFI_EVENT_STA_DISCONNECTED) {
		xEventGroupClearBits(wifi_events, TANK_WIFI_CONNECTED_BIT);
		if (wifi_retries < TANK_WIFI_MAX_RETRIES) {
			wifi_retries++;
			(void)esp_wifi_connect();
		} else {
			ESP_LOGE(TAG,
				 "Wi-Fi '%s' failed after %d tries; check the "
				 "provisioned credentials",
				 prov.ssid, wifi_retries);
			xEventGroupSetBits(wifi_events, TANK_WIFI_FAILED_BIT);
		}
	} else if (base == IP_EVENT && id == IP_EVENT_STA_GOT_IP) {
		wifi_retries = 0;
		ESP_LOGI(TAG, "Wi-Fi '%s' connected", prov.ssid);
		xEventGroupSetBits(wifi_events, TANK_WIFI_CONNECTED_BIT);
	}
}

int tank_iot_espidf_wifi_start(void)
{
	wifi_init_config_t init = WIFI_INIT_CONFIG_DEFAULT();
	wifi_config_t cfg = {0};

	if (!prov.loaded) {
		return -ENOENT;
	}
	wifi_events = xEventGroupCreate();
	if (wifi_events == NULL) {
		return -ENOMEM;
	}
	ESP_ERROR_CHECK(esp_netif_init());
	ESP_ERROR_CHECK(esp_event_loop_create_default());
	(void)esp_netif_create_default_wifi_sta();
	ESP_ERROR_CHECK(esp_wifi_init(&init));
	ESP_ERROR_CHECK(esp_event_handler_instance_register(WIFI_EVENT, ESP_EVENT_ANY_ID,
							    wifi_handler, NULL, NULL));
	ESP_ERROR_CHECK(esp_event_handler_instance_register(IP_EVENT, IP_EVENT_STA_GOT_IP,
							    wifi_handler, NULL, NULL));
	memcpy(cfg.sta.ssid, prov.ssid, strlen(prov.ssid));
	memcpy(cfg.sta.password, prov.pass, strlen(prov.pass));
	ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));
	ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_STA, &cfg));
	ESP_ERROR_CHECK(esp_wifi_start());
	return 0;
}

int tank_iot_espidf_wifi_wait(uint32_t timeout_ms)
{
	EventBits_t bits;

	if (wifi_events == NULL) {
		return -EINVAL;
	}
	bits = xEventGroupWaitBits(wifi_events, TANK_WIFI_CONNECTED_BIT | TANK_WIFI_FAILED_BIT,
				   pdFALSE, pdFALSE, pdMS_TO_TICKS(timeout_ms));
	return (bits & TANK_WIFI_CONNECTED_BIT) ? 0 : -ETIMEDOUT;
}

bool tank_iot_espidf_wifi_up(void)
{
	if (wifi_events == NULL) {
		return false;
	}
	return (xEventGroupGetBits(wifi_events) & TANK_WIFI_CONNECTED_BIT) != 0;
}

void tank_iot_espidf_on_puback(tank_iot_puback_fn fn, void *ctx)
{
	puback_fn = fn;
	puback_ctx = ctx;
}

static void mqtt_handler(void *arg, esp_event_base_t base, int32_t id, void *data)
{
	const esp_mqtt_event_handle_t ev = data;

	(void)arg;
	(void)base;
	(void)id;
	switch (ev->event_id) {
	case MQTT_EVENT_CONNECTED:
		ESP_LOGI(TAG, "broker connected");
		break;
	case MQTT_EVENT_DISCONNECTED:
		ESP_LOGW(TAG, "broker disconnected; records stay with the FRDM");
		break;
	case MQTT_EVENT_PUBLISHED:
		/* The PUBACK S-064 waits for before confirming to the FRDM. */
		if (puback_fn != NULL) {
			puback_fn(puback_ctx, ev->msg_id);
		}
		break;
	case MQTT_EVENT_ERROR:
		ESP_LOGE(TAG, "MQTT error; check the certificate and policy");
		break;
	default:
		break;
	}
}

int tank_iot_espidf_mqtt_start(void)
{
	const esp_mqtt_client_config_t cfg = {
	    .broker.address.uri = prov.uri,
	    .broker.verification.certificate = prov.root_ca,
	    .credentials.client_id = prov.device_id,
	    .credentials.authentication.certificate = prov.client_crt,
	    .credentials.authentication.key = prov.client_key,
	};

	if (!prov.loaded) {
		return -ENOENT;
	}
	mqtt_client = esp_mqtt_client_init(&cfg);
	if (mqtt_client == NULL) {
		return -EIO;
	}
	if (esp_mqtt_client_register_event(mqtt_client, ESP_EVENT_ANY_ID, mqtt_handler, NULL) !=
	    ESP_OK) {
		return -EIO;
	}
	if (esp_mqtt_client_start(mqtt_client) != ESP_OK) {
		return -EIO;
	}
	return 0;
}

int tank_iot_espidf_publish(void *ctx, const char *topic, const uint8_t *payload, size_t len)
{
	int msg_id;

	(void)ctx;
	if (mqtt_client == NULL || topic == NULL || payload == NULL) {
		return -EINVAL;
	}
	/* QoS 1, not retained: the broker's PUBACK is what S-064 waits for. */
	msg_id = esp_mqtt_client_publish(mqtt_client, topic, (const char *)payload, (int)len, 1, 0);
	if (msg_id < 0) {
		return -EIO;
	}
	return msg_id;
}

#endif /* TANK_IOT_ESPIDF */
