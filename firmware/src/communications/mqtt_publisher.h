/*
 * Publish the flash log to the cloud over MQTT, straight from the FRDM
 * (S-162, ADR-0004 amendments of 23 Dec 2026).
 *
 * tank_mqtt_publisher_send() is a tank_log_send_fn (log_forwarder.h). Items
 * go oldest first, as batches (record_batch.h), one QoS 1 message at a time
 * on tank/{device_id}/records. An item counts as delivered only once the
 * broker's PUBACK for its message arrives. Without one the session is dropped
 * and the items stay in the flash log to be sent again, so the cloud may see
 * a record twice; it deduplicates on boot id and seq.
 *
 * The broker is reached only through the injected tank_mqtt_ops, so this is
 * tested with no network. Phase 1: publish only. There is no subscribe and
 * nothing received reaches the measurement.
 */

#ifndef TANK_COMMUNICATIONS_MQTT_PUBLISHER_H_
#define TANK_COMMUNICATIONS_MQTT_PUBLISHER_H_

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "record_batch.h"

#define TANK_MQTT_TOPIC_PREFIX "tank/"
#define TANK_MQTT_TOPIC_SUFFIX "/records"
/* Both sizeofs count a NUL; one is the topic's own. */
#define TANK_MQTT_TOPIC_MAX                                                                        \
	(sizeof(TANK_MQTT_TOPIC_PREFIX) - 1U + TANK_RECORD_DEV_ID_MAX +                            \
	 sizeof(TANK_MQTT_TOPIC_SUFFIX))

/* ADR-0004 decision 8: a path has failed after about 10 s without an ack. */
#define TANK_MQTT_PUBACK_TIMEOUT_MS 10000U

/* All return 0 or a negative error. ctx is passed to each. */
struct tank_mqtt_ops {
	/* Open a session with the broker. Blocking, bounded by the transport. */
	int (*connect)(void *ctx);
	/* Send payload on topic at QoS 1 with this message id. */
	int (*publish)(void *ctx, const char *topic, const uint8_t *payload, size_t len,
		       uint16_t msg_id);
	/*
	 * Wait up to timeout_ms for a PUBACK and set *msg_id to the message it
	 * acknowledges. -EAGAIN once timeout_ms has passed without one.
	 */
	int (*wait_puback)(void *ctx, uint16_t *msg_id, uint32_t timeout_ms);
	/* Close the session; also called after a failed publish or wait. */
	void (*disconnect)(void *ctx);
	/* A millisecond clock that may wrap. */
	uint32_t (*now_ms)(void *ctx);
};

/* Counted in messages of one to five records, except encode_failures. */
struct tank_mqtt_publisher_stats {
	uint32_t published;
	uint32_t confirmed;
	uint32_t connect_errors;
	uint32_t publish_errors;
	uint32_t puback_errors;
	uint32_t stale_acks;
	uint32_t encode_failures;
};

/* Treat the fields as private; read the counters through stats. */
struct tank_mqtt_publisher {
	const char *dev_id;
	const struct tank_mqtt_ops *ops;
	void *ctx;
	uint32_t puback_timeout_ms;
	char topic[TANK_MQTT_TOPIC_MAX];
	bool connected;
	uint16_t msg_id;
	uint8_t payload[TANK_RECORD_BATCH_CBOR_MAX];
	struct tank_mqtt_publisher_stats stats;
};

/*
 * dev_id, ops and ctx must stay valid while pub is used. Returns 0, or
 * -EINVAL for a NULL argument or op, a zero timeout, or a device id that is
 * empty, longer than TANK_RECORD_DEV_ID_MAX or holds '/', '+' or '#'.
 */
int tank_mqtt_publisher_init(struct tank_mqtt_publisher *pub, const char *dev_id,
			     uint32_t puback_timeout_ms, const struct tank_mqtt_ops *ops,
			     void *ctx);

/*
 * A tank_log_send_fn; ctx is the struct tank_mqtt_publisher. Returns how many
 * leading items the broker acknowledged (1 to count, whole messages), or when
 * none: -ETIMEDOUT without a PUBACK in time, -EINVAL for a bad argument or an
 * item that cannot be encoded, or the failing op's error.
 */
int tank_mqtt_publisher_send(void *ctx, const struct tank_log_item *items, size_t count);

const struct tank_mqtt_publisher_stats *
tank_mqtt_publisher_stats(const struct tank_mqtt_publisher *pub);

#endif /* TANK_COMMUNICATIONS_MQTT_PUBLISHER_H_ */
