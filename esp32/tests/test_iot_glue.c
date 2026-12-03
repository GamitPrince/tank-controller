/*
 * Host tests for the IoT glue provisioning state and failover logic (S-121).
 * Unity framework; run by esp32/ci.sh in the esp32 CI job.
 */

#include "iot_glue.h"

#include <errno.h>
#include <stdint.h>
#include <string.h>

#include "unity.h"

void setUp(void)
{
}
void tearDown(void)
{
}

/* ---- helpers ---- */

static int stub_publish(void *ctx, const char *topic, const uint8_t *payload, size_t len)
{
	(void)ctx;
	(void)topic;
	(void)payload;
	(void)len;
	return 1;
}

static struct tank_iot_state make_state(void)
{
	struct tank_iot_state s;
	struct tank_iot_config cfg = {.mqtt_publish = stub_publish, .mqtt_ctx = NULL};
	TEST_ASSERT_EQUAL_INT(0, tank_iot_init(&s, &cfg));
	return s;
}

static uint8_t dummy_cert[16] = {0xDE, 0xAD, 0xBE, 0xEF};

/* ---- init ---- */

void test_init_null_state_returns_einval(void)
{
	struct tank_iot_config cfg = {.mqtt_publish = stub_publish};
	TEST_ASSERT_EQUAL_INT(-EINVAL, tank_iot_init(NULL, &cfg));
}

void test_init_null_config_returns_einval(void)
{
	struct tank_iot_state s;
	TEST_ASSERT_EQUAL_INT(-EINVAL, tank_iot_init(&s, NULL));
}

void test_init_valid_returns_zero(void)
{
	struct tank_iot_state s = make_state();
	(void)s;
}

/* ---- is_provisioned ---- */

void test_is_provisioned_false_after_init(void)
{
	struct tank_iot_state s = make_state();
	TEST_ASSERT_FALSE(tank_iot_is_provisioned(&s));
}

void test_is_provisioned_false_with_only_device_id(void)
{
	struct tank_iot_state s = make_state();
	TEST_ASSERT_EQUAL_INT(0, tank_iot_set_device_id(&s, "dev-001", 7U));
	TEST_ASSERT_FALSE(tank_iot_is_provisioned(&s));
}

void test_is_provisioned_false_with_only_cert(void)
{
	struct tank_iot_state s = make_state();
	TEST_ASSERT_EQUAL_INT(0, tank_iot_set_cert(&s, dummy_cert, sizeof(dummy_cert)));
	TEST_ASSERT_FALSE(tank_iot_is_provisioned(&s));
}

void test_is_provisioned_true_with_both(void)
{
	struct tank_iot_state s = make_state();
	TEST_ASSERT_EQUAL_INT(0, tank_iot_set_device_id(&s, "dev-001", 7U));
	TEST_ASSERT_EQUAL_INT(0, tank_iot_set_cert(&s, dummy_cert, sizeof(dummy_cert)));
	TEST_ASSERT_TRUE(tank_iot_is_provisioned(&s));
}

void test_is_provisioned_null_returns_false(void)
{
	TEST_ASSERT_FALSE(tank_iot_is_provisioned(NULL));
}

/* ---- set_device_id ---- */

void test_set_device_id_null_state_returns_einval(void)
{
	TEST_ASSERT_EQUAL_INT(-EINVAL, tank_iot_set_device_id(NULL, "x", 1U));
}

void test_set_device_id_null_id_returns_einval(void)
{
	struct tank_iot_state s = make_state();
	TEST_ASSERT_EQUAL_INT(-EINVAL, tank_iot_set_device_id(&s, NULL, 1U));
}

void test_set_device_id_empty_returns_einval(void)
{
	struct tank_iot_state s = make_state();
	TEST_ASSERT_EQUAL_INT(-EINVAL, tank_iot_set_device_id(&s, "", 0U));
}

void test_set_device_id_max_length_accepted(void)
{
	struct tank_iot_state s = make_state();
	const char id[TANK_IOT_DEVICE_ID_MAX] = "12345678901234567890123456789012";
	TEST_ASSERT_EQUAL_INT(0, tank_iot_set_device_id(&s, id, TANK_IOT_DEVICE_ID_MAX));
}

void test_set_device_id_too_long_returns_einval(void)
{
	struct tank_iot_state s = make_state();
	char id[TANK_IOT_DEVICE_ID_MAX + 1U];
	memset(id, 'a', sizeof(id));
	TEST_ASSERT_EQUAL_INT(-EINVAL, tank_iot_set_device_id(&s, id, TANK_IOT_DEVICE_ID_MAX + 1U));
}

void test_set_device_id_slash_returns_einval(void)
{
	struct tank_iot_state s = make_state();
	TEST_ASSERT_EQUAL_INT(-EINVAL, tank_iot_set_device_id(&s, "dev/001", 7U));
}

void test_set_device_id_plus_returns_einval(void)
{
	struct tank_iot_state s = make_state();
	TEST_ASSERT_EQUAL_INT(-EINVAL, tank_iot_set_device_id(&s, "dev+001", 7U));
}

void test_set_device_id_hash_returns_einval(void)
{
	struct tank_iot_state s = make_state();
	TEST_ASSERT_EQUAL_INT(-EINVAL, tank_iot_set_device_id(&s, "dev#001", 7U));
}

/* ---- set_cert ---- */

void test_set_cert_null_state_returns_einval(void)
{
	TEST_ASSERT_EQUAL_INT(-EINVAL, tank_iot_set_cert(NULL, dummy_cert, 4U));
}

void test_set_cert_null_cert_returns_einval(void)
{
	struct tank_iot_state s = make_state();
	TEST_ASSERT_EQUAL_INT(-EINVAL, tank_iot_set_cert(&s, NULL, 4U));
}

void test_set_cert_zero_length_returns_einval(void)
{
	struct tank_iot_state s = make_state();
	TEST_ASSERT_EQUAL_INT(-EINVAL, tank_iot_set_cert(&s, dummy_cert, 0U));
}

void test_set_cert_oversized_returns_einval(void)
{
	struct tank_iot_state s = make_state();
	uint8_t big[TANK_IOT_CERT_MAX + 1U];
	memset(big, 0xAB, sizeof(big));
	TEST_ASSERT_EQUAL_INT(-EINVAL, tank_iot_set_cert(&s, big, sizeof(big)));
}

void test_set_cert_valid_accepted(void)
{
	struct tank_iot_state s = make_state();
	TEST_ASSERT_EQUAL_INT(0, tank_iot_set_cert(&s, dummy_cert, sizeof(dummy_cert)));
}

/* ---- publish_fn ---- */

void test_publish_fn_null_when_not_provisioned(void)
{
	struct tank_iot_state s = make_state();
	TEST_ASSERT_NULL(tank_iot_publish_fn(&s));
}

void test_publish_fn_nonnull_when_provisioned(void)
{
	struct tank_iot_state s = make_state();
	tank_iot_set_device_id(&s, "dev-001", 7U);
	tank_iot_set_cert(&s, dummy_cert, sizeof(dummy_cert));
	TEST_ASSERT_NOT_NULL(tank_iot_publish_fn(&s));
}

void test_publish_fn_null_state_returns_null(void)
{
	TEST_ASSERT_NULL(tank_iot_publish_fn(NULL));
}

/* ---- failover tick ---- */

static struct tank_iot_failover make_failover(void)
{
	struct tank_iot_failover f = {
	    .current = TANK_IOT_NET_WIFI, .no_ack_ms = 0U, .wifi_recover_ms = 0U};
	return f;
}

void test_failover_stays_wifi_while_acks_arrive(void)
{
	struct tank_iot_failover f = make_failover();
	for (int i = 0; i < 20; i++) {
		enum tank_iot_net_state s = tank_iot_failover_tick(&f, true, true, 1000U);
		TEST_ASSERT_EQUAL_INT(TANK_IOT_NET_WIFI, s);
	}
}

void test_failover_wifi_to_4g_after_timeout(void)
{
	struct tank_iot_failover f = make_failover();
	enum tank_iot_net_state s = TANK_IOT_NET_WIFI;
	/* Feed 9 ticks of 1 s without ack (9 s, below threshold). */
	for (int i = 0; i < 9; i++) {
		s = tank_iot_failover_tick(&f, false, true, 1000U);
	}
	TEST_ASSERT_EQUAL_INT(TANK_IOT_NET_WIFI, s);
	/* One more tick crosses 10 s threshold. */
	s = tank_iot_failover_tick(&f, false, true, 1000U);
	TEST_ASSERT_EQUAL_INT(TANK_IOT_NET_4G, s);
}

void test_failover_wifi_down_goes_to_none(void)
{
	struct tank_iot_failover f = make_failover();
	enum tank_iot_net_state s = tank_iot_failover_tick(&f, false, false, 1000U);
	TEST_ASSERT_EQUAL_INT(TANK_IOT_NET_NONE, s);
}

void test_failover_none_recovers_to_wifi_when_up(void)
{
	struct tank_iot_failover f = make_failover();
	tank_iot_failover_tick(&f, false, false, 1000U); /* → NONE */
	enum tank_iot_net_state s = tank_iot_failover_tick(&f, false, true, 1000U);
	TEST_ASSERT_EQUAL_INT(TANK_IOT_NET_WIFI, s);
}

void test_failover_null_returns_none(void)
{
	TEST_ASSERT_EQUAL_INT(TANK_IOT_NET_NONE, tank_iot_failover_tick(NULL, true, true, 1000U));
}

/* ---- main ---- */

int main(void)
{
	UNITY_BEGIN();

	RUN_TEST(test_init_null_state_returns_einval);
	RUN_TEST(test_init_null_config_returns_einval);
	RUN_TEST(test_init_valid_returns_zero);

	RUN_TEST(test_is_provisioned_false_after_init);
	RUN_TEST(test_is_provisioned_false_with_only_device_id);
	RUN_TEST(test_is_provisioned_false_with_only_cert);
	RUN_TEST(test_is_provisioned_true_with_both);
	RUN_TEST(test_is_provisioned_null_returns_false);

	RUN_TEST(test_set_device_id_null_state_returns_einval);
	RUN_TEST(test_set_device_id_null_id_returns_einval);
	RUN_TEST(test_set_device_id_empty_returns_einval);
	RUN_TEST(test_set_device_id_max_length_accepted);
	RUN_TEST(test_set_device_id_too_long_returns_einval);
	RUN_TEST(test_set_device_id_slash_returns_einval);
	RUN_TEST(test_set_device_id_plus_returns_einval);
	RUN_TEST(test_set_device_id_hash_returns_einval);

	RUN_TEST(test_set_cert_null_state_returns_einval);
	RUN_TEST(test_set_cert_null_cert_returns_einval);
	RUN_TEST(test_set_cert_zero_length_returns_einval);
	RUN_TEST(test_set_cert_oversized_returns_einval);
	RUN_TEST(test_set_cert_valid_accepted);

	RUN_TEST(test_publish_fn_null_when_not_provisioned);
	RUN_TEST(test_publish_fn_nonnull_when_provisioned);
	RUN_TEST(test_publish_fn_null_state_returns_null);

	RUN_TEST(test_failover_stays_wifi_while_acks_arrive);
	RUN_TEST(test_failover_wifi_to_4g_after_timeout);
	RUN_TEST(test_failover_wifi_down_goes_to_none);
	RUN_TEST(test_failover_none_recovers_to_wifi_when_up);
	RUN_TEST(test_failover_null_returns_none);

	return UNITY_END();
}
