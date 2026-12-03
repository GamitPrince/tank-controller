#include <zephyr/ztest.h>
#include "../src/measurement/health.h"

static void test_health_init(void) {
	int ret = health_init();
	zassert_equal(ret, 0, "health_init failed");
}

static void test_health_heartbeat_starts_at_zero(void) {
	health_init();
	uint32_t hb = health_heartbeat();
	zassert_equal(hb, 0, "heartbeat should start at 0");
}

static void test_health_tick_increments_heartbeat(void) {
	health_init();
	uint32_t hb1 = health_heartbeat();
	health_tick();
	uint32_t hb2 = health_heartbeat();
	zassert_equal(hb2, hb1 + 1, "heartbeat should increment by 1");
}

static void test_health_tick_multiple_increments(void) {
	health_init();
	for (int i = 0; i < 10; i++) {
		health_tick();
	}
	uint32_t hb = health_heartbeat();
	zassert_equal(hb, 10, "heartbeat should be 10 after 10 ticks");
}

static void test_health_led_status_stub(void) {
	health_init();
#ifdef CONFIG_BOARD_NATIVE_SIM
	health_set_led_stub(false);
	zassert_false(health_led_status(), "LED should be false when stub set to false");
	health_set_led_stub(true);
	zassert_true(health_led_status(), "LED should be true when stub set to true");
#else
	ztest_skip("LED test only on native_sim");
#endif
}

ZTEST_SUITE(health, NULL, NULL, NULL, NULL);
ZTEST(health, test_health_init);
ZTEST(health, test_health_heartbeat_starts_at_zero);
ZTEST(health, test_health_tick_increments_heartbeat);
ZTEST(health, test_health_tick_multiple_increments);
ZTEST(health, test_health_led_status_stub);
