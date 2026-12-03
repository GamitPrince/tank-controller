/*
 * ESP32 IoT glue: provisioning state management and failover logic (S-121).
 *
 * Everything in this file is standard C tested on the host (ADR-0006 decision
 * 3). The ESP-IDF thin wrappers (Wi-Fi, 4G PPP, MQTT client) are compiled only
 * when TANK_IOT_ESPIDF is defined and are excluded from the 80% coverage gate.
 */

#include "iot_glue.h"

#include <errno.h>
#include <string.h>

static bool valid_device_id(const char *id, size_t len)
{
	if (len == 0U || len > TANK_IOT_DEVICE_ID_MAX) {
		return false;
	}
	for (size_t i = 0U; i < len; i++) {
		if (id[i] == '/' || id[i] == '+' || id[i] == '#') {
			return false;
		}
	}
	return true;
}

int tank_iot_init(struct tank_iot_state *s, const struct tank_iot_config *cfg)
{
	if (s == NULL || cfg == NULL) {
		return -EINVAL;
	}
	memset(s, 0, sizeof(*s));
	s->cfg = *cfg;
	s->failover.current = TANK_IOT_NET_WIFI;
	return 0;
}

bool tank_iot_is_provisioned(const struct tank_iot_state *s)
{
	if (s == NULL) {
		return false;
	}
	return s->device_id_set && s->cert_set;
}

int tank_iot_set_device_id(struct tank_iot_state *s, const char *id, size_t len)
{
	if (s == NULL || id == NULL) {
		return -EINVAL;
	}
	if (!valid_device_id(id, len)) {
		return -EINVAL;
	}
	memcpy(s->device_id, id, len);
	s->device_id[len] = '\0';
	s->device_id_set = true;
	return 0;
}

int tank_iot_set_cert(struct tank_iot_state *s, const uint8_t *cert, size_t len)
{
	if (s == NULL || cert == NULL) {
		return -EINVAL;
	}
	if (len == 0U || len > TANK_IOT_CERT_MAX) {
		return -EINVAL;
	}
	memcpy(s->cert, cert, len);
	s->cert_len = len;
	s->cert_set = true;
	return 0;
}

tank_iot_mqtt_publish_fn tank_iot_publish_fn(const struct tank_iot_state *s)
{
	if (!tank_iot_is_provisioned(s)) {
		return NULL;
	}
	return s->cfg.mqtt_publish;
}

enum tank_iot_net_state tank_iot_failover_tick(struct tank_iot_failover *f, bool cloud_acked,
					       bool wifi_up, uint32_t elapsed_ms)
{
	if (f == NULL) {
		return TANK_IOT_NET_NONE;
	}

	if (cloud_acked) {
		f->no_ack_ms = 0U;
	} else {
		f->no_ack_ms += elapsed_ms;
	}

	switch (f->current) {
	case TANK_IOT_NET_WIFI:
		if (!wifi_up) {
			f->current = TANK_IOT_NET_NONE;
			f->no_ack_ms = 0U;
		} else if (f->no_ack_ms >= TANK_IOT_FAILOVER_TIMEOUT_MS) {
			f->current = TANK_IOT_NET_4G;
			f->no_ack_ms = 0U;
			f->wifi_recover_ms = 0U;
		}
		break;

	case TANK_IOT_NET_4G:
		if (wifi_up) {
			/* [Confirm] 2 min steady Wi-Fi before switching back. */
			f->wifi_recover_ms += elapsed_ms;
			if (f->wifi_recover_ms >= 120000U) {
				f->current = TANK_IOT_NET_WIFI;
				f->wifi_recover_ms = 0U;
				f->no_ack_ms = 0U;
			}
		} else {
			f->wifi_recover_ms = 0U;
		}
		break;

	case TANK_IOT_NET_NONE:
		if (wifi_up) {
			f->current = TANK_IOT_NET_WIFI;
			f->no_ack_ms = 0U;
		}
		break;
	}

	return f->current;
}
