/*
 * Unit tests for the watchdog supervisor logic (S-123, P1-25).
 * The clock is a parameter, so timeouts are driven with fake times on
 * native_sim without waiting.
 */

#include <errno.h>

#include <zephyr/ztest.h>

#include "watchdog.h"

#define TIMEOUT_MS 30000
#define T0 1000

ZTEST_SUITE(safety_watchdog, NULL, NULL, NULL, NULL, NULL);

ZTEST(safety_watchdog, test_init_arms_full_window)
{
	struct tank_watchdog wd;

	zassert_ok(tank_watchdog_init(&wd, TIMEOUT_MS, T0));
	zassert_true(wd.armed);
	zassert_equal(wd.timeout_ms, TIMEOUT_MS);
	zassert_false(tank_watchdog_expired(&wd, T0));
	zassert_equal(tank_watchdog_time_to_expiry(&wd, T0), TIMEOUT_MS);
}

ZTEST(safety_watchdog, test_init_rejects_null)
{
	zassert_equal(tank_watchdog_init(NULL, TIMEOUT_MS, T0), -EINVAL);
}

ZTEST(safety_watchdog, test_init_rejects_zero_timeout)
{
	struct tank_watchdog wd;

	zassert_equal(tank_watchdog_init(&wd, 0, T0), -EINVAL);
}

ZTEST(safety_watchdog, test_feed_before_init_fails)
{
	struct tank_watchdog wd = {0};

	zassert_equal(tank_watchdog_feed(&wd, T0), -EAGAIN);
}

ZTEST(safety_watchdog, test_feed_rejects_null)
{
	zassert_equal(tank_watchdog_feed(NULL, T0), -EINVAL);
}

ZTEST(safety_watchdog, test_not_expired_before_window)
{
	struct tank_watchdog wd;

	zassert_ok(tank_watchdog_init(&wd, TIMEOUT_MS, T0));
	zassert_false(tank_watchdog_expired(&wd, T0 + TIMEOUT_MS - 1));
	zassert_equal(tank_watchdog_time_to_expiry(&wd, T0 + TIMEOUT_MS - 1), 1);
}

ZTEST(safety_watchdog, test_expired_at_window)
{
	struct tank_watchdog wd;

	zassert_ok(tank_watchdog_init(&wd, TIMEOUT_MS, T0));
	zassert_true(tank_watchdog_expired(&wd, T0 + TIMEOUT_MS));
	zassert_equal(tank_watchdog_time_to_expiry(&wd, T0 + TIMEOUT_MS), 0);
}

ZTEST(safety_watchdog, test_expired_past_window)
{
	struct tank_watchdog wd;

	zassert_ok(tank_watchdog_init(&wd, TIMEOUT_MS, T0));
	zassert_true(tank_watchdog_expired(&wd, T0 + TIMEOUT_MS + 5000));
	zassert_equal(tank_watchdog_time_to_expiry(&wd, T0 + TIMEOUT_MS + 5000), 0);
}

ZTEST(safety_watchdog, test_feed_resets_window)
{
	struct tank_watchdog wd;

	zassert_ok(tank_watchdog_init(&wd, TIMEOUT_MS, T0));

	/* Feed near the end of the window; the deadline moves out. */
	const int64_t fed_at = T0 + TIMEOUT_MS - 1;

	zassert_ok(tank_watchdog_feed(&wd, fed_at));
	zassert_false(tank_watchdog_expired(&wd, fed_at + TIMEOUT_MS - 1));
	zassert_true(tank_watchdog_expired(&wd, fed_at + TIMEOUT_MS));
}

ZTEST(safety_watchdog, test_expired_false_when_unarmed)
{
	struct tank_watchdog wd = {0};

	zassert_false(tank_watchdog_expired(&wd, T0));
	zassert_false(tank_watchdog_expired(NULL, T0));
}

ZTEST(safety_watchdog, test_time_to_expiry_sentinels)
{
	struct tank_watchdog wd = {0};

	zassert_equal(tank_watchdog_time_to_expiry(&wd, T0), -1);
	zassert_equal(tank_watchdog_time_to_expiry(NULL, T0), -1);
}
