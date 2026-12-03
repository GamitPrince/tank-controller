/*
 * ESP32 IoT glue: provisioning state, failover decisions, and the MQTT
 * publish callback for the publisher component (S-121, P1-12; ADR-0004
 * decisions 2, 7, 8 and amendment 4; ADR-0005 decisions 1, 5, 8;
 * ADR-0006 decisions 3, 5).
 *
 * This header covers only the testable logic. The thin wrappers over
 * ESP-IDF's Wi-Fi, 4G PPP, TLS and MQTT client live in iot_glue.c behind
 * TANK_IOT_ESPIDF guards; they are excluded from the host-test build and
 * the 80% coverage gate (ADR-0006 decision 3), and are covered by the
 * first end-to-end bench test (P1-25).
 *
 * Standard C only; no ESP-IDF headers here.
 */

#ifndef TANK_ESP32_IOT_GLUE_H_
#define TANK_ESP32_IOT_GLUE_H_

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

/* Must match the publisher's TANK_PUBLISHER_DEVICE_ID_MAX (S-064). */
#define TANK_IOT_DEVICE_ID_MAX 32U
/* Maximum DER certificate stored in NVS flash. */
#define TANK_IOT_CERT_MAX 4096U
/*
 * [Confirm] tuned in bench testing (ADR-0004 decision 8); expose as a
 * compile-time constant so it can be changed without a code edit.
 */
#define TANK_IOT_FAILOVER_TIMEOUT_MS 10000U

/* Send bytes to the MQTT broker; returns message id > 0 or negative error. */
typedef int (*tank_iot_mqtt_publish_fn)(void *ctx, const char *topic, const uint8_t *payload,
					size_t len);

struct tank_iot_config {
	/* Callbacks to the ESP-IDF MQTT layer; stubbed in host tests. */
	tank_iot_mqtt_publish_fn mqtt_publish;
	void *mqtt_ctx;
};

/*
 * Network path the failover state machine has chosen.
 * NONE means no path is currently usable.
 */
enum tank_iot_net_state {
	TANK_IOT_NET_WIFI = 0,
	TANK_IOT_NET_4G,
	TANK_IOT_NET_NONE,
};

/* Treat these fields as private; read state through the API. */
struct tank_iot_failover {
	enum tank_iot_net_state current;
	uint32_t no_ack_ms;
	uint32_t wifi_recover_ms;
};

/* Treat these fields as private; read state through the API. */
struct tank_iot_state {
	struct tank_iot_config cfg;
	char device_id[TANK_IOT_DEVICE_ID_MAX + 1U];
	uint8_t cert[TANK_IOT_CERT_MAX];
	size_t cert_len;
	bool device_id_set;
	bool cert_set;
	struct tank_iot_failover failover;
};

/* Returns 0, or -EINVAL for a NULL argument. */
int tank_iot_init(struct tank_iot_state *s, const struct tank_iot_config *cfg);

/* Returns true when both device_id and cert are stored. */
bool tank_iot_is_provisioned(const struct tank_iot_state *s);

/*
 * Store the device ID received in a PROVISIONING frame from the FRDM.
 * Accepts IDs that are non-empty, at most TANK_IOT_DEVICE_ID_MAX bytes,
 * and contain no MQTT topic wildcards ('/', '+', '#').
 * Returns 0, or -EINVAL for NULL or bad format.
 */
int tank_iot_set_device_id(struct tank_iot_state *s, const char *id, size_t len);

/*
 * Store the DER certificate received in a PROVISIONING frame or loaded from
 * NVS. Returns 0, or -EINVAL for NULL, zero length, or length > TANK_IOT_CERT_MAX.
 */
int tank_iot_set_cert(struct tank_iot_state *s, const uint8_t *cert, size_t len);

/*
 * Returns the mqtt_publish callback suitable for tank_publisher_init(),
 * or NULL when the state is not provisioned or is NULL.
 */
tank_iot_mqtt_publish_fn tank_iot_publish_fn(const struct tank_iot_state *s);

/*
 * Advance the failover state machine by elapsed_ms milliseconds.
 * cloud_acked: true when the MQTT layer confirmed a PUBACK this tick.
 * wifi_up: true when the Wi-Fi driver is connected.
 * Returns the path the caller should use.
 */
enum tank_iot_net_state tank_iot_failover_tick(struct tank_iot_failover *f, bool cloud_acked,
					       bool wifi_up, uint32_t elapsed_ms);

#endif /* TANK_ESP32_IOT_GLUE_H_ */
