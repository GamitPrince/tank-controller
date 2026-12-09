/*
 * ESP-IDF networking wrappers for the IoT glue (S-148; ADR-0004 decisions 2
 * and 7, ADR-0005, ADR-0006 decision 3).
 *
 * Thin wrappers over NVS, Wi-Fi, TLS and the MQTT client. They hold no
 * protocol logic, so they are excluded from the host build and the 80%
 * coverage gate and are covered by the bench test instead. The testable
 * provisioning and failover logic stays in iot_glue.h.
 *
 * Nothing here subscribes to a topic: the device is send-only (ADR-0004
 * decision 10, AGENTS.md section 1). Only PUBACKs come back.
 *
 * Provisioning lives in NVS, never in this repository (ADR-0005). Namespace
 * "tank", keys: device_id, wifi_ssid, wifi_pass, mqtt_uri, root_ca,
 * client_crt, client_key. See esp32/app/.env.example.
 */

#ifndef TANK_ESP32_IOT_GLUE_ESPIDF_H_
#define TANK_ESP32_IOT_GLUE_ESPIDF_H_

#ifdef TANK_IOT_ESPIDF

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "iot_glue.h"

/* Called from the MQTT task when the broker acknowledged msg_id. */
typedef void (*tank_iot_puback_fn)(void *ctx, int msg_id);

/*
 * Reads the provisioning from NVS into s (device ID and client certificate
 * through the host-tested setters) and into this module (Wi-Fi credentials,
 * broker URI, TLS material). Returns 0, -ENOENT when a key is missing, or a
 * negative errno. A missing key is reported, never guessed around.
 */
int tank_iot_espidf_provision_load(struct tank_iot_state *s);

/* The provisioned device ID, or NULL before a successful load. */
const char *tank_iot_espidf_device_id(void);

/* Brings up Wi-Fi station mode with the provisioned credentials. */
int tank_iot_espidf_wifi_start(void);

/* Waits for an IP address. Returns 0, or -ETIMEDOUT. */
int tank_iot_espidf_wifi_wait(uint32_t timeout_ms);

/* True while the station holds an IP address (feeds the failover tick). */
bool tank_iot_espidf_wifi_up(void);

/* Registers the PUBACK callback before the client starts. */
void tank_iot_espidf_on_puback(tank_iot_puback_fn fn, void *ctx);

/* Starts the MQTT-over-TLS client with the per-device certificate. */
int tank_iot_espidf_mqtt_start(void);

/*
 * The publish callback for tank_iot_config.mqtt_publish: one QoS 1 message,
 * not retained. Returns the message id the PUBACK will carry, or negative.
 */
int tank_iot_espidf_publish(void *ctx, const char *topic, const uint8_t *payload, size_t len);

#endif /* TANK_IOT_ESPIDF */

#endif /* TANK_ESP32_IOT_GLUE_ESPIDF_H_ */
