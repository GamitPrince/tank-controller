/*
 * ztest suite for the level sampler (S-175): each loop gets the result of its
 * own channel once per period, right after a scan, a failed loop does not stop
 * the other, and the scan is not held up by a round.
 */

#include <errno.h>
#include <string.h>

#include <zephyr/kernel.h>
#include <zephyr/ztest.h>

#include "level_sampler.h"

#define PERIOD_MS 100U
#define LONG_PERIOD_MS 60000U
/* As long as a round of the AD4111. */
#define ROUND_MS 85U
#define LEVELS 2U
#define FAILED 1U
/* 10 mA, and 1 mA more for each channel. */
#define BASE_MA 10.0f
#define TOLERANCE_MA 0.001f

static struct tank_level_sampler sampler;
static struct tank_loop_level levels[LEVELS];
static K_MUTEX_DEFINE(lock);

/* What the test's inputs do. */
static int input_error[TANK_AD4111_RESULTS];
static uint32_t round_ms;
static int64_t round_started_at;
static struct k_sem in_round;

static void measure_test_loops(struct tank_ad4111_result *by_channel)
{
	round_started_at = k_uptime_get();
	k_sem_give(&in_round);
	k_msleep(round_ms);
	for (uint8_t channel = 0U; channel < TANK_AD4111_RESULTS; channel++) {
		by_channel[channel] = (struct tank_ad4111_result){
		    .err = input_error[channel],
		    .reading = {.channel = channel,
				.not_ready = input_error[channel] != 0,
				.current_ma = BASE_MA + (float)channel}};
	}
}

static struct tank_level_sampler_config config(void)
{
	return (struct tank_level_sampler_config){.levels = levels,
						  .count = LEVELS,
						  .lock = &lock,
						  .measure = measure_test_loops,
						  .period_ms = PERIOD_MS};
}

static void start(void)
{
	const struct tank_level_sampler_config cfg = config();

	zassert_ok(tank_level_sampler_start(&sampler, &cfg));
}

static struct tank_loop_level_status status(size_t i)
{
	struct tank_loop_level_status st;

	zassert_ok(k_mutex_lock(&lock, K_FOREVER));
	zassert_ok(tank_loop_level_status(&levels[i], k_uptime_get_32(), &st));
	zassert_ok(k_mutex_unlock(&lock));
	return st;
}

static void before_each(void *fixture)
{
	ARG_UNUSED(fixture);
	round_ms = ROUND_MS;
	k_sem_init(&in_round, 0, 1);
	memset(input_error, 0, sizeof(input_error));
	zassert_equal(tank_loop_level_config_count(), LEVELS);
	for (size_t i = 0U; i < LEVELS; i++) {
		zassert_ok(tank_loop_level_init(&levels[i], tank_loop_level_config_at(i)));
	}
}

static void after_each(void *fixture)
{
	ARG_UNUSED(fixture);
	(void)tank_level_sampler_stop(&sampler);
}

ZTEST_SUITE(level_sampler, NULL, NULL, before_each, after_each, NULL);

ZTEST(level_sampler, test_each_loop_gets_the_result_of_its_own_channel)
{
	start();
	k_msleep(PERIOD_MS);
	for (size_t i = 0U; i < LEVELS; i++) {
		const struct tank_loop_level_status st = status(i);
		const float channel = (float)levels[i].config.channel;

		zassert_equal(st.quality, TANK_QUALITY_GOOD, "signal %u", st.signal_id);
		zassert_within(st.current_ma, BASE_MA + channel, TOLERANCE_MA, "signal %u",
			       st.signal_id);
	}
}

ZTEST(level_sampler, test_a_scan_always_finds_a_reading_of_one_period_ago)
{
	const struct tank_level_sampler_stats *st = tank_level_sampler_stats(&sampler);
	const uint32_t scans = 10U;

	start();
	/* The scan service's first scan is before the first round. */
	zassert_equal(status(0U).quality, TANK_QUALITY_UNCONFIGURED);
	for (uint32_t scan = 1U; scan <= scans; scan++) {
		k_msleep(PERIOD_MS);
		zassert_within(status(0U).age_ms, PERIOD_MS, 2U * scans, "scan %u: %u ms", scan,
			       status(0U).age_ms);
	}
	zassert_ok(tank_level_sampler_stop(&sampler));
	zassert_equal(st->rounds, scans + 1U, "stop waits for the round under way");
	zassert_equal(st->late, 0U);
	zassert_equal(st->faults, 0U);
	zassert_within(st->longest_round_ms, ROUND_MS, 2U);
}

ZTEST(level_sampler, test_a_failed_loop_does_not_stop_the_other)
{
	const uint8_t channel = levels[FAILED].config.channel;

	start();
	k_msleep(PERIOD_MS);
	input_error[channel] = -EIO;
	k_msleep(PERIOD_MS);
	for (size_t i = 0U; i < LEVELS; i++) {
		zassert_equal(status(i).quality,
			      (i == FAILED) ? TANK_QUALITY_FAULT : TANK_QUALITY_GOOD, "loop %zu",
			      i);
	}
	zassert_equal(tank_level_sampler_stats(&sampler)->faults, 1U);

	input_error[channel] = 0;
	k_msleep(TANK_LOOP_LEVEL_FAULT_HOLD_MS - PERIOD_MS);
	zassert_equal(status(FAILED).quality, TANK_QUALITY_FAULT, "still in the hold time");
	k_msleep(PERIOD_MS);
	zassert_equal(status(FAILED).quality, TANK_QUALITY_GOOD, "it recovers by itself");
}

ZTEST(level_sampler, test_the_lock_is_free_while_the_inputs_are_measured)
{
	start();
	zassert_ok(k_sem_take(&in_round, K_MSEC(PERIOD_MS)));
	zassert_ok(k_mutex_lock(&lock, K_NO_WAIT), "a scan would have to wait");
	zassert_ok(k_mutex_unlock(&lock));
}

ZTEST(level_sampler, test_late_rounds_are_counted)
{
	const struct tank_level_sampler_stats *st = tank_level_sampler_stats(&sampler);

	start();
	k_msleep(PERIOD_MS);
	/* Three periods end during this round: two rounds are lost, one is late. */
	round_ms = 3U * PERIOD_MS + ROUND_MS;
	k_msleep(PERIOD_MS);
	round_ms = ROUND_MS;
	k_msleep(4U * PERIOD_MS);
	zassert_ok(tank_level_sampler_stop(&sampler));
	zassert_equal(st->late, 2U, "%u late", st->late);
	zassert_within(st->longest_round_ms, 3U * PERIOD_MS + ROUND_MS, 2U);
}

ZTEST(level_sampler, test_it_stops_after_the_round_and_starts_again)
{
	struct tank_level_sampler_config cfg = config();
	struct tank_level_sampler other = {0};
	int64_t stop_at;

	cfg.period_ms = LONG_PERIOD_MS;
	zassert_ok(tank_level_sampler_start(&sampler, &cfg));
	zassert_equal(tank_level_sampler_start(&other, &cfg), -EALREADY);
	stop_at = k_uptime_get();
	zassert_ok(tank_level_sampler_stop(&sampler));
	zassert_true(k_uptime_get() - stop_at < ROUND_MS, "stop waited for a round");
	zassert_equal(tank_level_sampler_stop(&sampler), -EINVAL, "already stopped");

	start();
	zassert_ok(k_sem_take(&in_round, K_MSEC(PERIOD_MS)));
	zassert_ok(tank_level_sampler_stop(&sampler));
	zassert_true(k_uptime_get() - round_started_at >= ROUND_MS, "the round was cut off");
	zassert_equal(tank_level_sampler_stats(&sampler)->rounds, 1U);
}

ZTEST(level_sampler, test_bad_arguments_are_refused)
{
	struct tank_level_sampler_config cfg = config();

	zassert_equal(tank_level_sampler_start(NULL, &cfg), -EINVAL);
	zassert_equal(tank_level_sampler_start(&sampler, NULL), -EINVAL);
	cfg.levels = NULL;
	zassert_equal(tank_level_sampler_start(&sampler, &cfg), -EINVAL);
	cfg = config();
	cfg.count = 0U;
	zassert_equal(tank_level_sampler_start(&sampler, &cfg), -EINVAL);
	cfg = config();
	cfg.lock = NULL;
	zassert_equal(tank_level_sampler_start(&sampler, &cfg), -EINVAL);
	cfg = config();
	cfg.measure = NULL;
	zassert_equal(tank_level_sampler_start(&sampler, &cfg), -EINVAL);
	cfg = config();
	cfg.period_ms = 0U;
	zassert_equal(tank_level_sampler_start(&sampler, &cfg), -EINVAL);
	zassert_equal(tank_level_sampler_stop(NULL), -EINVAL);
	zassert_is_null(tank_level_sampler_stats(NULL));
}
