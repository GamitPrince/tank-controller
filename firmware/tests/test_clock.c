#include <zephyr/ztest.h>
#include <zephyr/kernel.h>
#include "../src/measurement/clock.h"

static void test_clock_init(void) {
	int ret = clock_init();
	zassert_equal(ret, 0, "clock_init failed");
}

static void test_clock_now_returns_valid_data(void) {
	clock_init();
	struct clock_now cn = clock_now();
	zassert_not_equal(cn.boot_id, 0, "boot_id should be non-zero");
	zassert_true(cn.boot_relative_ms >= 0, "boot_relative_ms should be non-negative");
}

static void test_clock_boot_id_is_consistent(void) {
	clock_init();
	uint32_t id1 = clock_get_boot_id();
	uint32_t id2 = clock_get_boot_id();
	zassert_equal(id1, id2, "boot_id should be consistent");
}

static void test_clock_time_known_flag_starts_false(void) {
	clock_init();
	bool known = clock_is_time_known();
	zassert_false(known, "time_known should start as false before SNTP");
}

static void test_clock_now_time_monotonic(void) {
	clock_init();
	struct clock_now cn1 = clock_now();
	k_sleep(K_MSEC(10));
	struct clock_now cn2 = clock_now();
	zassert_true(cn2.boot_relative_ms >= cn1.boot_relative_ms,
	             "boot_relative_ms should be monotonic");
}

ZTEST_SUITE(clock, NULL, NULL, NULL, NULL);
ZTEST(clock, test_clock_init);
ZTEST(clock, test_clock_now_returns_valid_data);
ZTEST(clock, test_clock_boot_id_is_consistent);
ZTEST(clock, test_clock_time_known_flag_starts_false);
ZTEST(clock, test_clock_now_time_monotonic);
