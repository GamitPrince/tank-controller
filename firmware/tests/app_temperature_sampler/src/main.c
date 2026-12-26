/*
 * ztest suite for the temperature sampler (S-172): each sensor gets the result
 * of its own chip select once per period, halfway between two scans, a failed
 * sensor does not stop the others, and the scan is not held up by a round.
 */

#include <errno.h>
#include <string.h>

#include <zephyr/kernel.h>
#include <zephyr/ztest.h>

#include "temperature_sampler.h"

#define PERIOD_MS 1000U
#define LONG_PERIOD_MS 60000U
#define ROUND_MS 80U
#define SENSORS 6U
#define FAILED 2U
/* 100 degC, and 1 degC more for each chip select. */
#define OHMS_AT_100_DEGC 138.5055f
#define OHMS_PER_DEGC 0.379f
#define TOLERANCE_DEGC 0.1f
#define RREF_OHMS 430.0f

static struct tank_temperature_sampler sampler;
static struct tank_product_temperature sensors[SENSORS];
static K_MUTEX_DEFINE(lock);

/* What the test's converters do. */
static int converter_error[TANK_MAX31865_RESULTS];
static uint32_t round_ms;
static int64_t round_started_at;
static struct k_sem in_round;

static void measure_test_converters(struct tank_max31865_result *by_chip_select)
{
	round_started_at = k_uptime_get();
	k_sem_give(&in_round);
	k_msleep(round_ms);
	for (uint32_t cs = 0U; cs < TANK_MAX31865_RESULTS; cs++) {
		const float ohms = OHMS_AT_100_DEGC + OHMS_PER_DEGC * (float)cs;

		by_chip_select[cs] = (struct tank_max31865_result){
		    .err = converter_error[cs],
		    .reading = {.resistance_ohms = ohms,
				.raw_code15 = (uint16_t)(ohms / RREF_OHMS * 32768.0f),
				.fault_bit = converter_error[cs] != 0}};
	}
}

static struct tank_temperature_sampler_config config(void)
{
	return (struct tank_temperature_sampler_config){.sensors = sensors,
							.count = SENSORS,
							.lock = &lock,
							.measure = measure_test_converters,
							.period_ms = PERIOD_MS};
}

static void start(void)
{
	const struct tank_temperature_sampler_config cfg = config();

	zassert_ok(tank_temperature_sampler_start(&sampler, &cfg));
}

static struct tank_product_temperature_status status(size_t i)
{
	struct tank_product_temperature_status st;

	zassert_ok(k_mutex_lock(&lock, K_FOREVER));
	zassert_ok(tank_product_temperature_status(&sensors[i], k_uptime_get_32(), &st));
	zassert_ok(k_mutex_unlock(&lock));
	return st;
}

static void before_each(void *fixture)
{
	ARG_UNUSED(fixture);
	round_ms = ROUND_MS;
	k_sem_init(&in_round, 0, 1);
	memset(converter_error, 0, sizeof(converter_error));
	zassert_equal(tank_product_temperature_config_count(), SENSORS);
	for (size_t i = 0U; i < SENSORS; i++) {
		zassert_ok(tank_product_temperature_init(&sensors[i],
							 tank_product_temperature_config_at(i)));
	}
}

static void after_each(void *fixture)
{
	ARG_UNUSED(fixture);
	(void)tank_temperature_sampler_stop(&sampler);
}

ZTEST_SUITE(temperature_sampler, NULL, NULL, before_each, after_each, NULL);

ZTEST(temperature_sampler, test_each_sensor_gets_the_result_of_its_own_chip_select)
{
	start();
	k_msleep(PERIOD_MS);
	for (size_t i = 0U; i < SENSORS; i++) {
		const struct tank_product_temperature_status st = status(i);
		const float cs = (float)sensors[i].config.chip_select;

		zassert_equal(st.quality, TANK_QUALITY_GOOD, "signal %u", st.signal_id);
		zassert_within(st.temperature_degc, 100.0f + cs, TOLERANCE_DEGC, "signal %u",
			       st.signal_id);
	}
}

ZTEST(temperature_sampler, test_a_scan_always_finds_a_reading_of_half_a_period_ago)
{
	const struct tank_temperature_sampler_stats *st = tank_temperature_sampler_stats(&sampler);
	const uint32_t scans = 10U;

	start();
	/* The scan service's first scan is before the first round. */
	zassert_equal(status(0U).quality, TANK_QUALITY_UNCONFIGURED);
	for (uint32_t scan = 1U; scan <= scans; scan++) {
		k_msleep(PERIOD_MS);
		zassert_within(status(0U).age_ms, PERIOD_MS / 2U, 2U * scans, "scan %u: %u ms",
			       scan, status(0U).age_ms);
	}
	zassert_ok(tank_temperature_sampler_stop(&sampler));
	zassert_equal(st->rounds, scans);
	zassert_equal(st->late, 0U);
	zassert_equal(st->faults, 0U);
	zassert_within(st->longest_round_ms, ROUND_MS, 2U);
}

ZTEST(temperature_sampler, test_a_failed_sensor_does_not_stop_the_others)
{
	const uint32_t cs = sensors[FAILED].config.chip_select;

	start();
	k_msleep(PERIOD_MS);
	converter_error[cs] = -EIO;
	k_msleep(PERIOD_MS);
	for (size_t i = 0U; i < SENSORS; i++) {
		zassert_equal(status(i).quality,
			      (i == FAILED) ? TANK_QUALITY_FAULT : TANK_QUALITY_GOOD, "sensor %zu",
			      i);
	}
	zassert_equal(tank_temperature_sampler_stats(&sampler)->faults, 1U);

	converter_error[cs] = 0;
	k_msleep(TANK_PRODUCT_TEMPERATURE_FAULT_HOLD_MS - PERIOD_MS);
	zassert_equal(status(FAILED).quality, TANK_QUALITY_FAULT, "still in the hold time");
	k_msleep(PERIOD_MS);
	zassert_equal(status(FAILED).quality, TANK_QUALITY_GOOD, "it recovers by itself");
}

ZTEST(temperature_sampler, test_the_lock_is_free_while_the_converters_measure)
{
	start();
	zassert_ok(k_sem_take(&in_round, K_MSEC(PERIOD_MS)));
	zassert_ok(k_mutex_lock(&lock, K_NO_WAIT), "a scan would have to wait");
	zassert_ok(k_mutex_unlock(&lock));
}

ZTEST(temperature_sampler, test_late_rounds_are_counted)
{
	const struct tank_temperature_sampler_stats *st = tank_temperature_sampler_stats(&sampler);

	start();
	k_msleep(PERIOD_MS);
	/* Three periods end during this round: two rounds are lost, one is late. */
	round_ms = 3U * PERIOD_MS + ROUND_MS;
	k_msleep(PERIOD_MS);
	round_ms = ROUND_MS;
	k_msleep(4U * PERIOD_MS);
	zassert_ok(tank_temperature_sampler_stop(&sampler));
	zassert_equal(st->late, 2U, "%u late", st->late);
	zassert_within(st->longest_round_ms, 3U * PERIOD_MS + ROUND_MS, 2U);
}

ZTEST(temperature_sampler, test_it_stops_after_the_round_and_starts_again)
{
	struct tank_temperature_sampler_config cfg = config();
	struct tank_temperature_sampler other = {0};
	int64_t stop_at;

	cfg.period_ms = LONG_PERIOD_MS;
	zassert_ok(tank_temperature_sampler_start(&sampler, &cfg));
	zassert_equal(tank_temperature_sampler_start(&other, &cfg), -EALREADY);
	stop_at = k_uptime_get();
	zassert_ok(tank_temperature_sampler_stop(&sampler));
	zassert_true(k_uptime_get() - stop_at < ROUND_MS, "stop waited for a round");
	zassert_equal(tank_temperature_sampler_stop(&sampler), -EINVAL, "already stopped");

	start();
	zassert_ok(k_sem_take(&in_round, K_MSEC(PERIOD_MS)));
	zassert_ok(tank_temperature_sampler_stop(&sampler));
	zassert_true(k_uptime_get() - round_started_at >= ROUND_MS, "the round was cut off");
	zassert_equal(tank_temperature_sampler_stats(&sampler)->rounds, 1U);
}

ZTEST(temperature_sampler, test_bad_arguments_are_refused)
{
	struct tank_temperature_sampler_config cfg = config();

	zassert_equal(tank_temperature_sampler_start(NULL, &cfg), -EINVAL);
	zassert_equal(tank_temperature_sampler_start(&sampler, NULL), -EINVAL);
	cfg.sensors = NULL;
	zassert_equal(tank_temperature_sampler_start(&sampler, &cfg), -EINVAL);
	cfg = config();
	cfg.count = 0U;
	zassert_equal(tank_temperature_sampler_start(&sampler, &cfg), -EINVAL);
	cfg = config();
	cfg.lock = NULL;
	zassert_equal(tank_temperature_sampler_start(&sampler, &cfg), -EINVAL);
	cfg = config();
	cfg.measure = NULL;
	zassert_equal(tank_temperature_sampler_start(&sampler, &cfg), -EINVAL);
	cfg = config();
	cfg.period_ms = 0U;
	zassert_equal(tank_temperature_sampler_start(&sampler, &cfg), -EINVAL);
	zassert_equal(tank_temperature_sampler_stop(NULL), -EINVAL);
	zassert_is_null(tank_temperature_sampler_stats(NULL));
}
