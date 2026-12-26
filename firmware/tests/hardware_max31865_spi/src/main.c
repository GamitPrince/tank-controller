/*
 * ztest suite for the round over all MAX31865 converters (S-172): each chip
 * select reads its own converter, a broken wire or a value beyond the limits is
 * a fault, a value that was not measured in this round is never given, and a
 * converter that fails does not stop the others.
 */

#include <errno.h>
#include <string.h>

#include <zephyr/kernel.h>
#include <zephyr/ztest.h>

#include "fake_converters.h"
#include "max31865_spi.h"

#define FIRST TANK_MAX31865_CHIP_SELECT_MIN
#define LAST TANK_MAX31865_CHIP_SELECT_MAX
#define OHMS 100.0f
#define OTHER_OHMS 150.0f
/* One step of the converter is 0.013 ohm. */
#define TOLERANCE_OHMS 0.02f
#define ROUND_MAX_MS 100
#define FAILED 3U
/* Three wires and the 50 Hz filter, as in the overlay, and the current off. */
#define CONFIG_AFTER_A_ROUND 0x11U

static struct tank_max31865_result results[TANK_MAX31865_RESULTS];

static void measure(void)
{
	/* An entry that is not written shows. */
	memset(results, 0xA5, sizeof(results));
	tank_max31865_spi_round(results);
}

static void check_measured(uint32_t cs, float ohms)
{
	zassert_equal(results[cs].err, 0, "CS%u: error %d", cs, results[cs].err);
	zassert_false(results[cs].reading.fault_bit, "CS%u", cs);
	zassert_equal(results[cs].reading.fault_flags, 0U, "CS%u", cs);
	zassert_within(results[cs].reading.resistance_ohms, ohms, TOLERANCE_OHMS, "CS%u", cs);
}

static void check_no_measurement(uint32_t cs, int err)
{
	zassert_equal(results[cs].err, err, "CS%u: error %d", cs, results[cs].err);
	zassert_true(results[cs].reading.fault_bit, "CS%u", cs);
	zassert_equal(results[cs].reading.resistance_ohms, 0.0f, "CS%u", cs);
}

static void check_the_others(uint32_t failed)
{
	for (uint32_t cs = FIRST; cs <= LAST; cs++) {
		if (cs != failed) {
			check_measured(cs, OHMS);
		}
	}
}

static void before_each(void *fixture)
{
	ARG_UNUSED(fixture);
	fake_converters_reset();
}

ZTEST_SUITE(max31865_spi, NULL, NULL, before_each, NULL, NULL);

ZTEST(max31865_spi, test_each_chip_select_reads_its_own_converter)
{
	for (uint32_t cs = FIRST; cs <= LAST; cs++) {
		fake_converter_set_ohms(cs, OHMS + 10.0f * (float)cs);
	}
	measure();
	for (uint32_t cs = FIRST; cs <= LAST; cs++) {
		check_measured(cs, OHMS + 10.0f * (float)cs);
	}
	check_no_measurement(0U, -ENODEV);
}

ZTEST(max31865_spi, test_a_round_is_short_and_leaves_the_currents_off)
{
	const int64_t started = k_uptime_get();

	measure();
	zassert_true(k_uptime_get() - started <= ROUND_MAX_MS);
	for (uint32_t cs = FIRST; cs <= LAST; cs++) {
		zassert_equal(fake_converter_config(cs), CONFIG_AFTER_A_ROUND, "CS%u", cs);
		zassert_true(fake_converter_current_on_ms(cs) > 0U, "CS%u", cs);
		zassert_true(fake_converter_current_on_ms(cs) <= ROUND_MAX_MS, "CS%u", cs);
	}
}

ZTEST(max31865_spi, test_a_broken_wire_is_a_fault_however_it_shows)
{
	static const enum fake_state wires[] = {FAKE_WIRE_READS_HIGHEST, FAKE_WIRE_READS_ZERO,
						FAKE_WIRE_READS_NORMAL};

	for (size_t i = 0U; i < ARRAY_SIZE(wires); i++) {
		fake_converter_set(FAILED, wires[i]);
		measure();
		zassert_equal(results[FAILED].err, 0, "wire %zu", i);
		zassert_true(results[FAILED].reading.fault_bit, "wire %zu", i);
		zassert_not_equal(results[FAILED].reading.fault_flags, 0U, "wire %zu", i);
		check_the_others(FAILED);

		fake_converter_set(FAILED, FAKE_OK);
		measure();
		check_measured(FAILED, OHMS);
	}
}

ZTEST(max31865_spi, test_a_value_beyond_the_limits_is_a_fault)
{
	fake_converter_set_ohms(1U, 80.70f);  /* -49 degC */
	fake_converter_set_ohms(2U, 79.91f);  /* -51 degC */
	fake_converter_set_ohms(5U, 211.70f); /* 299 degC */
	fake_converter_set_ohms(6U, 212.40f); /* 301 degC */
	measure();
	check_measured(1U, 80.70f);
	zassert_equal(results[2].reading.fault_flags, TANK_MAX31865_FAULT_RTD_LOW_THRESHOLD);
	check_measured(5U, 211.70f);
	zassert_equal(results[6].reading.fault_flags, TANK_MAX31865_FAULT_RTD_HIGH_THRESHOLD);
}

ZTEST(max31865_spi, test_a_missing_converter_does_not_stop_the_others)
{
	fake_converter_set(FAILED, FAKE_MISSING_LOW);
	measure();
	check_no_measurement(FAILED, -EIO);
	check_the_others(FAILED);

	fake_converter_set(FAILED, FAKE_MISSING_HIGH);
	measure();
	check_no_measurement(FAILED, -EIO);
	check_the_others(FAILED);

	fake_converter_set(FAILED, FAKE_OK);
	measure();
	check_measured(FAILED, OHMS);
}

ZTEST(max31865_spi, test_an_old_value_is_never_given_again)
{
	measure();
	check_measured(FAILED, OHMS);

	fake_converter_set_ohms(FAILED, OTHER_OHMS);
	fake_converter_set(FAILED, FAKE_DOES_NOT_START);
	measure();
	check_no_measurement(FAILED, -EIO);
	fake_converter_set(FAILED, FAKE_DOES_NOT_END);
	measure();
	check_no_measurement(FAILED, -ETIMEDOUT);
	check_the_others(FAILED);
	zassert_equal(fake_converter_config(FAILED), CONFIG_AFTER_A_ROUND, "after an error too");

	fake_converter_set(FAILED, FAKE_OK);
	measure();
	check_measured(FAILED, OTHER_OHMS);
}

ZTEST(max31865_spi, test_a_converter_that_lost_its_power_gives_no_value_in_that_round)
{
	/* Before the look for broken wires, and during the measurement. */
	static const uint32_t moments_ms[] = {5U, 40U};

	for (size_t i = 0U; i < ARRAY_SIZE(moments_ms); i++) {
		fake_converter_lose_power_in(FAILED, moments_ms[i]);
		measure();
		check_no_measurement(FAILED, -EIO);
		check_the_others(FAILED);
		measure();
		check_measured(FAILED, OHMS);
	}
	/* Between two rounds nothing is lost: each round writes the settings. */
	fake_converter_lose_power_in(FAILED, 1U);
	k_msleep(10);
	measure();
	check_measured(FAILED, OHMS);
}

ZTEST(max31865_spi, test_a_garbled_answer_is_not_a_value)
{
	fake_converter_set(FAILED, FAKE_GARBLES_RESULTS);
	measure();
	check_no_measurement(FAILED, -EIO);
	check_the_others(FAILED);
}

ZTEST(max31865_spi, test_a_transfer_error_stays_with_its_converter)
{
	fake_converter_set(FAILED, FAKE_TRANSFER_FAILS);
	measure();
	check_no_measurement(FAILED, -ECANCELED);
	check_the_others(FAILED);
}

ZTEST(max31865_spi, test_a_bus_that_is_not_ready_gives_no_value)
{
	struct device_state *state = fake_converters_bus()->state;

	state->initialized = false;
	measure();
	state->initialized = true;
	for (uint32_t cs = FIRST; cs <= LAST; cs++) {
		check_no_measurement(cs, -ENODEV);
	}
}
