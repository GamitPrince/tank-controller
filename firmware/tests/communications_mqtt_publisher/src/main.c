/*
 * ztest suite for publishing the flash log over MQTT (S-162): the real flash
 * log (S-039) and log_forwarder with a fake broker behind tank_mqtt_ops.
 */

#include <errno.h>
#include <string.h>

#include <zephyr/sys/crc.h>
#include <zephyr/ztest.h>

#include "flash_log.h"
#include "log_forwarder.h"
#include "mqtt_publisher.h"
#include "record_cbor.h"
#include "scan_gen.h"

#define DEV_ID "tank-test-01"
#define TOPIC "tank/tank-test-01/records"
#define LONGEST_ID "0123456789abcdef0123456789abcdef"
#define RING_SECTORS 4U
#define BATCH_CAP 8U
#define TIMEOUT_MS 10000U
#define STALE_ACK_MS 4000U
#define TWO_MESSAGE_SCANS (TANK_RECORD_BATCH_MAX + 2U)
#define FILL_SCANS 2000U
#define LOG_MAX 4U
#define CBOR_ARRAY_HEAD 0x80U
#define BOOT 0U

/* The broker, and what the FRDM asked of it. */
static struct fake_broker {
	int connect_error;
	int publish_error;
	int wait_error;
	uint32_t lose_acks;
	/* Answer every wait with a PUBACK for another message. */
	bool stale_acks;
	/* Acknowledge this many messages, then none; 0 for no limit. */
	uint32_t ack_limit;
	bool session;
	uint16_t pending_id;
	uint32_t clock_ms;
	uint32_t connects;
	uint32_t disconnects;
	uint32_t messages;
	uint32_t acks;
	uint32_t records;
	size_t len[LOG_MAX];
	uint16_t crc[LOG_MAX];
} broker;

static struct tank_flash_log log;
static struct tank_log_item batch[BATCH_CAP];
static struct tank_mqtt_publisher pub;

static int fake_connect(void *ctx)
{
	ARG_UNUSED(ctx);
	if (broker.connect_error != 0) {
		return broker.connect_error;
	}
	zassert_false(broker.session, "connected twice");
	broker.session = true;
	broker.connects++;
	return 0;
}

static int fake_publish(void *ctx, const char *topic, const uint8_t *payload, size_t len,
			uint16_t msg_id)
{
	ARG_UNUSED(ctx);
	zassert_true(broker.session, "published without a session");
	zassert_str_equal(topic, TOPIC);
	zassert_not_equal(msg_id, 0U, "MQTT forbids message id 0");
	if (broker.publish_error != 0) {
		return broker.publish_error;
	}
	if (broker.messages < LOG_MAX) {
		broker.len[broker.messages] = len;
		broker.crc[broker.messages] = crc16_ccitt(0U, payload, len);
	}
	broker.messages++;
	broker.records += payload[0] & ~CBOR_ARRAY_HEAD;
	broker.pending_id = msg_id;
	return 0;
}

static int fake_wait_puback(void *ctx, uint16_t *msg_id, uint32_t timeout_ms)
{
	ARG_UNUSED(ctx);
	if (broker.wait_error != 0) {
		return broker.wait_error;
	}
	if (broker.stale_acks) {
		broker.clock_ms += MIN(STALE_ACK_MS, timeout_ms);
		*msg_id = broker.pending_id + 1U;
		return 0;
	}
	if (broker.lose_acks > 0U || (broker.ack_limit > 0U && broker.acks >= broker.ack_limit)) {
		broker.lose_acks -= (broker.lose_acks > 0U) ? 1U : 0U;
		broker.clock_ms += timeout_ms;
		return -EAGAIN;
	}
	broker.acks++;
	*msg_id = broker.pending_id;
	return 0;
}

static void fake_disconnect(void *ctx)
{
	ARG_UNUSED(ctx);
	broker.session = false;
	broker.disconnects++;
}

static uint32_t fake_now_ms(void *ctx)
{
	ARG_UNUSED(ctx);
	return broker.clock_ms;
}

static const struct tank_mqtt_ops ops = {.connect = fake_connect,
					 .publish = fake_publish,
					 .wait_puback = fake_wait_puback,
					 .disconnect = fake_disconnect,
					 .now_ms = fake_now_ms};

static const struct tank_log_forwarder fw = {.log = &log,
					     .send_fn = tank_mqtt_publisher_send,
					     .ctx = &pub,
					     .batch = batch,
					     .batch_cap = BATCH_CAP};

static void append_scans(uint32_t count)
{
	struct tank_scan s;

	for (uint32_t seq = 1U; seq <= count; seq++) {
		scan_gen(&s, BOOT, seq, false);
		zassert_ok(tank_flash_log_append(&log, &s));
	}
}

/* Assert that message index is a CBOR array of n scans from seq first. */
static void check_message(uint32_t index, uint32_t first, uint32_t n)
{
	static uint8_t buf[TANK_RECORD_BATCH_CBOR_MAX];
	struct tank_log_item item = {.kind = TANK_LOG_ITEM_SCAN};
	size_t len = 1U;

	buf[0] = (uint8_t)(CBOR_ARRAY_HEAD | n);
	for (uint32_t seq = first; seq < first + n; seq++) {
		scan_gen(&item.scan, BOOT, seq, false);
		len += tank_record_cbor_encode_item(DEV_ID, &item, &buf[len], sizeof(buf) - len);
	}
	zassert_equal(broker.len[index], len, "message %u length", index);
	zassert_equal(broker.crc[index], crc16_ccitt(0U, buf, len), "message %u content", index);
}

static void before_each(void *fixture)
{
	struct tank_flash_log_config cfg = scan_gen_log_config(RING_SECTORS);

	ARG_UNUSED(fixture);
	scan_gen_erase();
	zassert_ok(tank_flash_log_mount(&log, &cfg));
	broker = (struct fake_broker){0};
	zassert_ok(tank_mqtt_publisher_init(&pub, DEV_ID, TIMEOUT_MS, &ops, NULL));
}

ZTEST_SUITE(mqtt_publisher, NULL, NULL, before_each, NULL, NULL);

ZTEST(mqtt_publisher, test_batches_of_five_oldest_first_on_one_session)
{
	append_scans(TWO_MESSAGE_SCANS);
	zassert_equal(tank_log_forwarder_poll(&fw), TWO_MESSAGE_SCANS);
	zassert_equal(tank_log_forwarder_poll(&fw), 0, "all acknowledged");
	zassert_equal(broker.messages, 2U);
	check_message(0U, 1U, TANK_RECORD_BATCH_MAX);
	check_message(1U, TANK_RECORD_BATCH_MAX + 1U, TWO_MESSAGE_SCANS - TANK_RECORD_BATCH_MAX);
	zassert_equal(broker.connects, 1U);
	zassert_equal(broker.disconnects, 0U);
	zassert_equal(tank_mqtt_publisher_stats(&pub)->confirmed, 2U);
}

ZTEST(mqtt_publisher, test_failed_connect_keeps_the_records)
{
	append_scans(1U);
	broker.connect_error = -ECONNREFUSED;
	zassert_equal(tank_log_forwarder_poll(&fw), -ECONNREFUSED);
	zassert_equal(tank_mqtt_publisher_stats(&pub)->connect_errors, 1U);

	broker.connect_error = 0;
	zassert_equal(tank_log_forwarder_poll(&fw), 1);
	check_message(0U, 1U, 1U);
}

ZTEST(mqtt_publisher, test_failed_publish_reconnects_and_resends)
{
	append_scans(1U);
	broker.publish_error = -ENOTCONN;
	zassert_equal(tank_log_forwarder_poll(&fw), -ENOTCONN);
	zassert_equal(tank_mqtt_publisher_stats(&pub)->publish_errors, 1U);
	zassert_equal(broker.disconnects, 1U);

	broker.publish_error = 0;
	zassert_equal(tank_log_forwarder_poll(&fw), 1);
	zassert_equal(broker.connects, 2U);
	check_message(0U, 1U, 1U);
}

ZTEST(mqtt_publisher, test_lost_puback_times_out_and_the_batch_is_resent)
{
	append_scans(1U);
	broker.lose_acks = 1U;
	zassert_equal(tank_log_forwarder_poll(&fw), -ETIMEDOUT);
	zassert_equal(broker.clock_ms, TIMEOUT_MS);
	zassert_false(broker.session, "the session was dropped");

	zassert_equal(tank_log_forwarder_poll(&fw), 1);
	zassert_equal(broker.messages, 2U);
	check_message(0U, 1U, 1U);
	check_message(1U, 1U, 1U);
}

ZTEST(mqtt_publisher, test_stale_pubacks_never_confirm_or_extend_the_wait)
{
	append_scans(1U);
	/* The clock wraps during the wait. */
	broker.clock_ms = UINT32_MAX - STALE_ACK_MS;
	broker.stale_acks = true;
	zassert_equal(tank_log_forwarder_poll(&fw), -ETIMEDOUT);
	zassert_equal(broker.clock_ms - (UINT32_MAX - STALE_ACK_MS), TIMEOUT_MS);
	zassert_equal(tank_mqtt_publisher_stats(&pub)->stale_acks, 3U);
	zassert_equal(tank_mqtt_publisher_stats(&pub)->confirmed, 0U);
}

ZTEST(mqtt_publisher, test_lost_connection_while_waiting_is_returned)
{
	append_scans(1U);
	broker.wait_error = -ECONNRESET;
	zassert_equal(tank_log_forwarder_poll(&fw), -ECONNRESET);
	zassert_equal(tank_mqtt_publisher_stats(&pub)->puback_errors, 1U);
	zassert_false(broker.session);
}

ZTEST(mqtt_publisher, test_only_confirmed_messages_are_acknowledged)
{
	append_scans(TWO_MESSAGE_SCANS);
	broker.ack_limit = 1U;
	zassert_equal(tank_log_forwarder_poll(&fw), TANK_RECORD_BATCH_MAX);

	broker.ack_limit = 0U;
	zassert_equal(tank_log_forwarder_poll(&fw), TWO_MESSAGE_SCANS - TANK_RECORD_BATCH_MAX);
	check_message(2U, TANK_RECORD_BATCH_MAX + 1U, TWO_MESSAGE_SCANS - TANK_RECORD_BATCH_MAX);
}

ZTEST(mqtt_publisher, test_outage_backlog_with_a_gap_is_sent_once)
{
	int rc;

	append_scans(FILL_SCANS);
	zassert_true(tank_flash_log_lost_scans(&log) > 0U, "the small ring overflowed");
	while ((rc = tank_log_forwarder_poll(&fw)) > 0) {
	}
	zassert_equal(rc, 0);
	zassert_true(broker.records > FILL_SCANS - tank_flash_log_lost_scans(&log),
		     "every kept scan and at least one gap");
	zassert_equal(broker.acks, broker.messages);
}

ZTEST(mqtt_publisher, test_item_that_cannot_be_encoded_is_not_delivered)
{
	/* A gap that counts no lost scans is refused by the encoder. */
	struct tank_log_item items[2] = {{.kind = TANK_LOG_ITEM_SCAN}, {.kind = TANK_LOG_ITEM_GAP}};

	scan_gen(&items[0].scan, BOOT, 1U, false);
	zassert_equal(tank_mqtt_publisher_send(&pub, items, 2U), 1);
	check_message(0U, 1U, 1U);
	zassert_equal(tank_mqtt_publisher_send(&pub, &items[1], 1U), -EINVAL);
	zassert_equal(broker.messages, 1U);
	zassert_equal(tank_mqtt_publisher_stats(&pub)->encode_failures, 2U);
}

ZTEST(mqtt_publisher, test_message_id_skips_zero)
{
	append_scans(1U);
	pub.msg_id = UINT16_MAX;
	zassert_equal(tank_log_forwarder_poll(&fw), 1);
	zassert_equal(broker.pending_id, 1U);
}

ZTEST(mqtt_publisher, test_device_id_must_fit_one_topic_level)
{
	static const char *const bad[] = {"", "a/b", "a+", "#", LONGEST_ID "0"};

	ARRAY_FOR_EACH(bad, i)
	{
		zassert_equal(tank_mqtt_publisher_init(&pub, bad[i], TIMEOUT_MS, &ops, NULL),
			      -EINVAL, "id %u", (unsigned int)i);
	}
	zassert_ok(tank_mqtt_publisher_init(&pub, LONGEST_ID, TIMEOUT_MS, &ops, NULL));
	zassert_str_equal(pub.topic, "tank/" LONGEST_ID "/records");
}

ZTEST(mqtt_publisher, test_bad_arguments)
{
	struct tank_mqtt_ops no_wait = ops;
	uint8_t buf[1];
	size_t len;

	no_wait.wait_puback = NULL;
	zassert_equal(tank_mqtt_publisher_init(NULL, DEV_ID, TIMEOUT_MS, &ops, NULL), -EINVAL);
	zassert_equal(tank_mqtt_publisher_init(&pub, NULL, TIMEOUT_MS, &ops, NULL), -EINVAL);
	zassert_equal(tank_mqtt_publisher_init(&pub, DEV_ID, 0U, &ops, NULL), -EINVAL);
	zassert_equal(tank_mqtt_publisher_init(&pub, DEV_ID, TIMEOUT_MS, NULL, NULL), -EINVAL);
	zassert_equal(tank_mqtt_publisher_init(&pub, DEV_ID, TIMEOUT_MS, &no_wait, NULL), -EINVAL);
	zassert_equal(tank_mqtt_publisher_send(NULL, batch, 1U), -EINVAL);
	zassert_equal(tank_mqtt_publisher_send(&pub, NULL, 1U), -EINVAL);
	zassert_equal(tank_mqtt_publisher_send(&pub, batch, 0U), -EINVAL);
	zassert_is_null(tank_mqtt_publisher_stats(NULL));
	zassert_equal(tank_record_batch_pack(DEV_ID, batch, 1U, buf, 0U, &len), 0U);
}
