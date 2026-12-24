/*
 * The publisher's connection to the real broker: Zephyr's MQTT client over
 * TLS (S-164, ADR-0004 decision 7, ADR-0005 as amended 23 Dec 2026).
 *
 * Implements tank_mqtt_ops (mqtt_publisher.h). Both ends are always checked:
 * the broker's certificate against the CA, its dates and the broker's name,
 * and this device by its own certificate. The private key stays in PSA; TLS
 * only gets its number. Certificate dates need a clock, so there is no
 * connection before the system clock is set.
 *
 * Every call has a time limit. Publish only: there is no subscribe call.
 *
 * Like net_zephyr.c this calls the real network, so it is proven on the bench
 * and not built for the unit tests.
 */

#ifndef TANK_COMMUNICATIONS_MQTT_TLS_H_
#define TANK_COMMUNICATIONS_MQTT_TLS_H_

#include <stdbool.h>
#include <stdint.h>

#include <zephyr/net/mqtt.h>
#include <zephyr/net/socket.h>

#include "device_certs.h"
#include "mqtt_publisher.h"

/* Holds a packet's headers; the payload is sent from the publisher's buffer. */
#define TANK_MQTT_TLS_PACKET_MAX 256U

struct tank_mqtt_tls_config {
	/* Name or IP address, which the broker's certificate must be for. */
	const char *host;
	uint16_t port;
	const char *dev_id;
	/* Checked by tank_device_certs_load. */
	const struct tank_device_certs *certs;
};

/* Treat the fields as private. */
struct tank_mqtt_tls {
	struct tank_mqtt_tls_config cfg;
	struct mqtt_client client;
	struct net_sockaddr_storage broker;
	uint8_t rx[TANK_MQTT_TLS_PACKET_MAX];
	uint8_t tx[TANK_MQTT_TLS_PACKET_MAX];
	bool answered;
	bool accepted;
	bool acked;
	uint16_t acked_id;
	int last_error;
};

/*
 * Hand the certificates and the key's number to TLS. cfg's pointers must stay
 * valid while tls is used. Call it once, after the device key was prepared.
 * Returns 0, -EINVAL for a missing argument, or the TLS layer's error.
 */
int tank_mqtt_tls_init(struct tank_mqtt_tls *tls, const struct tank_mqtt_tls_config *cfg);

/* The ops to give the publisher, with the struct tank_mqtt_tls as ctx. */
const struct tank_mqtt_ops *tank_mqtt_tls_ops(void);

#endif /* TANK_COMMUNICATIONS_MQTT_TLS_H_ */
