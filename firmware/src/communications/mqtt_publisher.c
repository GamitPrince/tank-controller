/* See mqtt_publisher.h. */

#include "mqtt_publisher.h"

#include <errno.h>
#include <string.h>

/* The id's length, or 0 if it cannot be used as one level of a topic. */
static size_t topic_id_len(const char *id)
{
	size_t n = 0U;

	while (id[n] != '\0') {
		if (n == TANK_RECORD_DEV_ID_MAX || id[n] == '/' || id[n] == '+' || id[n] == '#') {
			return 0U;
		}
		n++;
	}
	return n;
}

static bool ops_valid(const struct tank_mqtt_ops *ops)
{
	return ops != NULL && ops->connect != NULL && ops->publish != NULL &&
	       ops->wait_puback != NULL && ops->disconnect != NULL && ops->now_ms != NULL;
}

int tank_mqtt_publisher_init(struct tank_mqtt_publisher *pub, const char *dev_id,
			     uint32_t puback_timeout_ms, const struct tank_mqtt_ops *ops, void *ctx)
{
	const size_t prefix = sizeof(TANK_MQTT_TOPIC_PREFIX) - 1U;
	const size_t id_len = (dev_id == NULL) ? 0U : topic_id_len(dev_id);

	if (pub == NULL || id_len == 0U || puback_timeout_ms == 0U || !ops_valid(ops)) {
		return -EINVAL;
	}
	memset(pub, 0, sizeof(*pub));
	pub->dev_id = dev_id;
	pub->ops = ops;
	pub->ctx = ctx;
	pub->puback_timeout_ms = puback_timeout_ms;
	memcpy(pub->topic, TANK_MQTT_TOPIC_PREFIX, prefix);
	memcpy(&pub->topic[prefix], dev_id, id_len);
	/* The suffix's sizeof includes its NUL, which ends the topic. */
	memcpy(&pub->topic[prefix + id_len], TANK_MQTT_TOPIC_SUFFIX,
	       sizeof(TANK_MQTT_TOPIC_SUFFIX));
	return 0;
}

static int ensure_connected(struct tank_mqtt_publisher *pub)
{
	int rc;

	if (pub->connected) {
		return 0;
	}
	rc = pub->ops->connect(pub->ctx);
	if (rc != 0) {
		pub->stats.connect_errors++;
		return rc;
	}
	pub->connected = true;
	return 0;
}

static void drop_session(struct tank_mqtt_publisher *pub)
{
	pub->ops->disconnect(pub->ctx);
	pub->connected = false;
}

/* A stale PUBACK does not restart the wait, so one message is bounded. */
static int await_puback(struct tank_mqtt_publisher *pub)
{
	const uint32_t start = pub->ops->now_ms(pub->ctx);
	uint32_t elapsed = 0U;

	while (elapsed < pub->puback_timeout_ms) {
		uint16_t acked = 0U;
		int rc = pub->ops->wait_puback(pub->ctx, &acked, pub->puback_timeout_ms - elapsed);

		if (rc == 0 && acked == pub->msg_id) {
			return 0;
		}
		if (rc == 0) {
			pub->stats.stale_acks++;
		} else if (rc != -EAGAIN) {
			return rc;
		}
		elapsed = pub->ops->now_ms(pub->ctx) - start;
	}
	return -ETIMEDOUT;
}

/* Publish pub->payload and wait until the broker has it. */
static int publish_payload(struct tank_mqtt_publisher *pub, size_t len)
{
	int rc = ensure_connected(pub);

	if (rc != 0) {
		return rc;
	}
	/* MQTT does not allow message id 0. */
	pub->msg_id = (pub->msg_id == UINT16_MAX) ? 1U : (uint16_t)(pub->msg_id + 1U);
	rc = pub->ops->publish(pub->ctx, pub->topic, pub->payload, len, pub->msg_id);
	if (rc != 0) {
		pub->stats.publish_errors++;
		drop_session(pub);
		return rc;
	}
	pub->stats.published++;
	rc = await_puback(pub);
	if (rc != 0) {
		pub->stats.puback_errors++;
		drop_session(pub);
		return rc;
	}
	pub->stats.confirmed++;
	return 0;
}

int tank_mqtt_publisher_send(void *ctx, const struct tank_log_item *items, size_t count)
{
	struct tank_mqtt_publisher *pub = ctx;
	size_t done = 0U;
	int rc = 0;

	if (pub == NULL || items == NULL || count == 0U) {
		return -EINVAL;
	}
	while (done < count && rc == 0) {
		const size_t left = count - done;
		const size_t want = (left < TANK_RECORD_BATCH_MAX) ? left : TANK_RECORD_BATCH_MAX;
		size_t len = 0U;
		const size_t n = tank_record_batch_pack(pub->dev_id, &items[done], want,
							pub->payload, sizeof(pub->payload), &len);

		if (n < want) {
			pub->stats.encode_failures++;
		}
		rc = (n == 0U) ? -EINVAL : publish_payload(pub, len);
		if (rc == 0) {
			done += n;
		}
		if (n < want) {
			break;
		}
	}
	return (done > 0U) ? (int)done : rc;
}

const struct tank_mqtt_publisher_stats *
tank_mqtt_publisher_stats(const struct tank_mqtt_publisher *pub)
{
	return (pub == NULL) ? NULL : &pub->stats;
}
