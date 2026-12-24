/*
 * ztest suite for the contact sampler (S-170): every contact gets one sample
 * per period, a change counts after the debounce and at most one sample late,
 * a contact that cannot be sampled does not stop the others, and rounds that
 * come late are counted.
 */

#include <errno.h>

#include <zephyr/kernel.h>
#include <zephyr/ztest.h>

#include "contact_sampler.h"

#define PERIOD_MS 10U
#define LONG_PERIOD_MS 10000U
#define DEBOUNCE_MS 200U
#define SCAN_MS 50U
#define RUN_MS 500U
#define SETTLE_MS 5U
#define STOP_SLACK_MS 5
#define HOLD_MS 35U
#define ALARM 0U
#define PUMP 1U
#define CONTACTS 2U

static const struct tank_level_switch_config contact_cfg[CONTACTS] = {
    [ALARM] = {.signal_id = 3001U,
	       .channel = 1U,
	       .sense = TANK_CONTACT_NORMALLY_CLOSED,
	       .debounce_ms = DEBOUNCE_MS,
	       .scan_interval_ms = SCAN_MS},
    [PUMP] = {.signal_id = 3022U,
	      .channel = 4U,
	      .sense = TANK_CONTACT_NORMALLY_OPEN,
	      .debounce_ms = DEBOUNCE_MS,
	      .scan_interval_ms = SCAN_MS}};

static struct tank_contact_sampler sampler;
static struct tank_level_switch contacts[CONTACTS];
static K_MUTEX_DEFINE(lock);

/* What the test's inputs do. */
static bool closed[CONTACTS];
static int read_error[CONTACTS];
static uint32_t samples[CONTACTS];
static uint32_t hold_once_ms;

static int sample_test_input(struct tank_level_switch *sw, uint32_t now_ms)
{
	const size_t i = (size_t)(sw - contacts);
	const uint32_t hold_ms = hold_once_ms;

	samples[i]++;
	hold_once_ms = 0U;
	k_busy_wait(hold_ms * USEC_PER_MSEC);
	if (read_error[i] != 0) {
		return read_error[i];
	}
	return tank_level_switch_sample(sw, closed[i], now_ms);
}

static struct tank_contact_sampler_config config(void)
{
	return (struct tank_contact_sampler_config){.contacts = contacts,
						    .count = CONTACTS,
						    .lock = &lock,
						    .sample = sample_test_input,
						    .period_ms = PERIOD_MS};
}

static void start(void)
{
	const struct tank_contact_sampler_config cfg = config();

	zassert_ok(tank_contact_sampler_start(&sampler, &cfg));
}

static struct tank_level_switch_status status(size_t i)
{
	struct tank_level_switch_status st;

	zassert_ok(k_mutex_lock(&lock, K_FOREVER));
	zassert_ok(tank_level_switch_status(&contacts[i], k_uptime_get_32(), &st));
	zassert_ok(k_mutex_unlock(&lock));
	return st;
}

static void before_each(void *fixture)
{
	ARG_UNUSED(fixture);
	hold_once_ms = 0U;
	for (size_t i = 0U; i < CONTACTS; i++) {
		closed[i] = true;
		read_error[i] = 0;
		samples[i] = 0U;
		zassert_ok(tank_level_switch_init(&contacts[i], &contact_cfg[i]));
	}
}

static void after_each(void *fixture)
{
	ARG_UNUSED(fixture);
	(void)tank_contact_sampler_stop(&sampler);
}

ZTEST_SUITE(contact_sampler, NULL, NULL, before_each, after_each, NULL);

ZTEST(contact_sampler, test_every_contact_gets_one_sample_per_period)
{
	const struct tank_contact_sampler_stats *st = tank_contact_sampler_stats(&sampler);

	start();
	/* As at boot: the thread waits until the starting one lets it run. */
	k_busy_wait(HOLD_MS * USEC_PER_MSEC);
	zassert_equal(st->rounds, 0U);
	k_msleep(RUN_MS);
	zassert_ok(tank_contact_sampler_stop(&sampler));

	zassert_within(st->rounds, RUN_MS / PERIOD_MS, 1U, "%u rounds", st->rounds);
	zassert_equal(samples[ALARM], st->rounds);
	zassert_equal(samples[PUMP], st->rounds);
	zassert_equal(st->late, 0U, "the wait before the first round does not count");
	zassert_equal(st->errors, 0U);
	zassert_within(st->longest_gap_ms, PERIOD_MS, 1U);
	zassert_equal(status(ALARM).state, TANK_SWITCH_CLEAR);
	zassert_equal(status(PUMP).state, TANK_SWITCH_ASSERTED);
}

ZTEST(contact_sampler, test_a_change_shorter_than_the_debounce_is_not_reported)
{
	start();
	k_msleep(RUN_MS);
	closed[ALARM] = false;
	k_msleep(DEBOUNCE_MS - PERIOD_MS);
	closed[ALARM] = true;
	for (uint32_t ms = 0U; ms < RUN_MS; ms += PERIOD_MS) {
		zassert_equal(status(ALARM).state, TANK_SWITCH_CLEAR);
		k_msleep(PERIOD_MS);
	}
}

ZTEST(contact_sampler, test_a_held_change_is_confirmed_at_most_one_sample_late)
{
	int64_t opened_at;

	start();
	k_msleep(RUN_MS + SETTLE_MS);
	zassert_equal(status(ALARM).state, TANK_SWITCH_CLEAR);

	opened_at = k_uptime_get();
	closed[ALARM] = false;
	while (status(ALARM).state != TANK_SWITCH_ASSERTED) {
		zassert_true(k_uptime_get() - opened_at <= DEBOUNCE_MS + PERIOD_MS, "too late");
		k_msleep(1);
	}
	zassert_true(k_uptime_get() - opened_at >= DEBOUNCE_MS, "too early");
	zassert_equal(status(PUMP).state, TANK_SWITCH_ASSERTED, "the other contact is as it was");
}

ZTEST(contact_sampler, test_a_contact_that_cannot_be_sampled_does_not_stop_the_others)
{
	const struct tank_contact_sampler_stats *st = tank_contact_sampler_stats(&sampler);

	start();
	k_msleep(RUN_MS);
	zassert_true(status(ALARM).live);

	read_error[ALARM] = -EIO;
	closed[PUMP] = false;
	k_msleep(RUN_MS);
	zassert_false(status(ALARM).live, "an old state is not shown as live");
	zassert_true(status(PUMP).live);
	zassert_equal(status(PUMP).state, TANK_SWITCH_CLEAR);
	zassert_within(st->errors, RUN_MS / PERIOD_MS, 1U, "%u errors", st->errors);
}

ZTEST(contact_sampler, test_late_rounds_are_counted)
{
	const struct tank_contact_sampler_stats *st = tank_contact_sampler_stats(&sampler);

	start();
	k_msleep(RUN_MS);
	hold_once_ms = HOLD_MS;
	k_msleep(RUN_MS);
	zassert_ok(tank_contact_sampler_stop(&sampler));
	/* Three periods ended in those 35 ms: two rounds are lost, one is late. */
	zassert_equal(st->late, HOLD_MS / PERIOD_MS - 1U, "%u late", st->late);
	zassert_within(st->longest_gap_ms, HOLD_MS, 1U, "%u ms", st->longest_gap_ms);
}

ZTEST(contact_sampler, test_it_stops_at_once_and_starts_again)
{
	struct tank_contact_sampler_config cfg = config();
	struct tank_contact_sampler other = {0};
	int64_t stop_at;

	cfg.period_ms = LONG_PERIOD_MS;
	zassert_ok(tank_contact_sampler_start(&sampler, &cfg));
	zassert_equal(tank_contact_sampler_start(&other, &cfg), -EALREADY);
	k_msleep(SETTLE_MS);
	zassert_equal(tank_contact_sampler_stats(&sampler)->rounds, 1U, "the first is at once");
	stop_at = k_uptime_get();
	zassert_ok(tank_contact_sampler_stop(&sampler));
	zassert_true(k_uptime_get() - stop_at <= STOP_SLACK_MS, "stop waited out the period");
	zassert_equal(tank_contact_sampler_stop(&sampler), -EINVAL, "already stopped");
	start();
}

ZTEST(contact_sampler, test_bad_arguments_are_refused)
{
	struct tank_contact_sampler_config cfg = config();

	zassert_equal(tank_contact_sampler_start(NULL, &cfg), -EINVAL);
	zassert_equal(tank_contact_sampler_start(&sampler, NULL), -EINVAL);
	cfg.contacts = NULL;
	zassert_equal(tank_contact_sampler_start(&sampler, &cfg), -EINVAL);
	cfg = config();
	cfg.count = 0U;
	zassert_equal(tank_contact_sampler_start(&sampler, &cfg), -EINVAL);
	cfg.count = TANK_CONTACT_SAMPLER_MAX + 1U;
	zassert_equal(tank_contact_sampler_start(&sampler, &cfg), -EINVAL);
	cfg = config();
	cfg.lock = NULL;
	zassert_equal(tank_contact_sampler_start(&sampler, &cfg), -EINVAL);
	cfg = config();
	cfg.sample = NULL;
	zassert_equal(tank_contact_sampler_start(&sampler, &cfg), -EINVAL);
	cfg = config();
	cfg.period_ms = 0U;
	zassert_equal(tank_contact_sampler_start(&sampler, &cfg), -EINVAL);
	zassert_equal(tank_contact_sampler_stop(NULL), -EINVAL);
	zassert_is_null(tank_contact_sampler_stats(NULL));
}
