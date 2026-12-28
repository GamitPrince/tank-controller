/*
 * ztest suite for reading the 4-20 mA loops through the AD4111 (S-175): each
 * channel gives the current of its own input, a round fits into its period also
 * with a slow chip, a value that was not measured in this round is never given,
 * and a chip that was away or lost its settings is set up again.
 */

#include <errno.h>
#include <string.h>

#include <zephyr/kernel.h>
#include <zephyr/ztest.h>

#include "ad4111_spi.h"
#include "fake_ad4111.h"

#define RADAR 1U
#define PRESSURE 2U
/* The current inputs of the two channels in app.overlay. */
#define RADAR_INPUT 3U
#define PRESSURE_INPUT 0U
#define TOLERANCE_MA 0.001f
/* The period of the level sampler. */
#define ROUND_MAX_MS 100
#define NO_CHIP_MAX_MS 5
/* The chip's internal clock may be off by this much. */
#define CLOCK_ERROR_PERMILLE 25
#define REG_GPIOCON 0x06U
#define REG_FILTCON_0 0x28U
/* 25 conversions a second: enough against 50 Hz, and short enough for two loops. */
#define FILTER_25_SPS 0x0B00U

static struct tank_ad4111_result results[TANK_AD4111_RESULTS];

static void measure(void)
{
	/* An entry that is not written shows. */
	memset(results, 0xA5, sizeof(results));
	tank_ad4111_spi_round(results);
}

static void check_measured(uint8_t channel, float ma)
{
	const struct tank_ad4111_result *result = &results[channel];

	zassert_equal(result->err, 0, "channel %u: error %d", channel, result->err);
	zassert_true(tank_ad4111_reading_ok(&result->reading), "channel %u", channel);
	zassert_equal(result->reading.channel, channel);
	zassert_within(result->reading.current_ma, ma, TOLERANCE_MA, "channel %u: %d uA", channel,
		       (int)(result->reading.current_ma * 1000.0f));
}

static void check_no_measurement(int err)
{
	for (uint8_t channel = RADAR; channel <= PRESSURE; channel++) {
		zassert_equal(results[channel].err, err, "channel %u: error %d", channel,
			      results[channel].err);
		zassert_false(tank_ad4111_reading_ok(&results[channel].reading));
		zassert_equal(results[channel].reading.channel, channel);
		zassert_equal(results[channel].reading.current_ma, 0.0f);
	}
}

static void set_loops(float radar_ma, float pressure_ma)
{
	fake_ad4111_set_ma(RADAR_INPUT, radar_ma);
	fake_ad4111_set_ma(PRESSURE_INPUT, pressure_ma);
}

/* A chip that the module does not know yet: the first round sets it up. */
static void before_each(void *fixture)
{
	ARG_UNUSED(fixture);
	fake_ad4111_reset();
	fake_ad4111_set(FAKE_TRANSFER_FAILS);
	measure();
	fake_ad4111_reset();
}

ZTEST_SUITE(ad4111_spi, NULL, NULL, before_each, NULL, NULL);

ZTEST(ad4111_spi, test_the_simulated_chip_makes_the_checksum_of_the_datasheet)
{
	static const uint8_t example[] = {0x65, 0x43, 0x21};

	zassert_equal(fake_ad4111_checksum(example, sizeof(example)), 0x86);
}

ZTEST(ad4111_spi, test_each_channel_gives_the_current_of_its_own_input)
{
	static const float currents[] = {0.5f, 3.6f, 4.0f, 12.0f, 20.0f, 21.0f, 24.0f};

	for (size_t i = 0U; i < ARRAY_SIZE(currents); i++) {
		set_loops(currents[i], 24.5f - currents[i]);
		measure();
		check_measured(RADAR, currents[i]);
		check_measured(PRESSURE, 24.5f - currents[i]);
	}
	zassert_equal(results[0].err, -ENODEV, "entry 0 is not a channel");
	zassert_false(tank_ad4111_reading_ok(&results[0].reading));
	zassert_equal(fake_ad4111_resets(), 1U, "set up once, not in every round");
	zassert_equal(fake_ad4111_reg(REG_FILTCON_0), FILTER_25_SPS);
	zassert_equal(fake_ad4111_reg(REG_GPIOCON), 0x0800U, "the chip's outputs are not used");
}

ZTEST(ad4111_spi, test_a_round_fits_into_its_period_with_any_clock)
{
	static const int32_t errors[] = {-CLOCK_ERROR_PERMILLE, 0, CLOCK_ERROR_PERMILLE};

	set_loops(5.0f, 19.0f);
	for (size_t i = 0U; i < ARRAY_SIZE(errors); i++) {
		fake_ad4111_set_clock_error(errors[i]);
		for (uint32_t round = 0U; round < 3U; round++) {
			const int64_t started = k_uptime_get();

			measure();
			check_measured(RADAR, 5.0f);
			check_measured(PRESSURE, 19.0f);
			zassert_true(k_uptime_get() - started < ROUND_MAX_MS, "clock %d, round %u",
				     errors[i], round);
			k_msleep(ROUND_MAX_MS);
		}
	}
}

ZTEST(ad4111_spi, test_a_current_the_chip_cannot_measure_is_not_ok)
{
	/* A broken loop can read slightly below zero. */
	set_loops(-0.002f, 12.0f);
	measure();
	zassert_equal(results[RADAR].err, 0);
	zassert_true(results[RADAR].reading.adc_error);
	zassert_false(tank_ad4111_reading_ok(&results[RADAR].reading));
	check_measured(PRESSURE, 12.0f);

	set_loops(12.0f, 60.0f);
	measure();
	check_measured(RADAR, 12.0f);
	zassert_equal(results[PRESSURE].err, 0);
	zassert_true(results[PRESSURE].reading.adc_error);
	zassert_equal(fake_ad4111_resets(), 1U, "that is no reason to set the chip up again");
}

ZTEST(ad4111_spi, test_a_missing_chip_gives_no_value_and_is_used_when_it_comes)
{
	static const struct {
		enum fake_state state;
		int err;
	} missing[] = {{FAKE_MISSING_LOW, -EBADMSG},
		       {FAKE_MISSING_HIGH, -EBADMSG},
		       {FAKE_TRANSFER_FAILS, -ECANCELED}};

	for (size_t i = 0U; i < ARRAY_SIZE(missing); i++) {
		int64_t started;

		fake_ad4111_set(missing[i].state);
		measure();
		started = k_uptime_get();
		measure();
		check_no_measurement(missing[i].err);
		zassert_true(k_uptime_get() - started <= NO_CHIP_MAX_MS, "it waited for nothing");

		fake_ad4111_set(FAKE_OK);
		measure();
		check_measured(RADAR, 12.0f);
		check_measured(PRESSURE, 12.0f);
	}
}

ZTEST(ad4111_spi, test_another_chip_is_refused)
{
	fake_ad4111_set(FAKE_OTHER_CHIP);
	measure();
	check_no_measurement(-EIO);
}

ZTEST(ad4111_spi, test_a_chip_that_lost_its_power_gives_no_value_in_that_round)
{
	/* Before the round, and during the first and the second conversion. */
	static const uint32_t moments_ms[] = {0U, 20U, 60U};

	measure();
	for (size_t i = 0U; i < ARRAY_SIZE(moments_ms); i++) {
		fake_ad4111_lose_power_in(moments_ms[i]);
		measure();
		check_no_measurement(-EBADMSG);
		measure();
		check_measured(RADAR, 12.0f);
		check_measured(PRESSURE, 12.0f);
	}
}

ZTEST(ad4111_spi, test_a_setting_that_changed_gives_no_value_and_is_put_right)
{
	/* The reference, the coding, the filter, the offset, the gain, the interface,
	 * and the chip's flag that it refused a write.
	 */
	static const struct {
		uint8_t reg;
		uint32_t bits;
		uint32_t after_ms;
	} flips[] = {{0x01U, 0x8000U, 20U},   {0x20U, 0x1000U, 20U},   {0x28U, 0x0100U, 60U},
		     {0x30U, 0x000100U, 20U}, {0x38U, 0x800000U, 20U}, {0x02U, 0x0100U, 60U},
		     {0x00U, 0x0020U, 20U}};

	measure();
	for (size_t i = 0U; i < ARRAY_SIZE(flips); i++) {
		fake_ad4111_flip_in(flips[i].after_ms, flips[i].reg, flips[i].bits);
		measure();
		check_no_measurement(-EIO);
		measure();
		check_measured(RADAR, 12.0f);
		check_measured(PRESSURE, 12.0f);
	}
}

ZTEST(ad4111_spi, test_an_old_value_is_never_given_again)
{
	measure();
	check_measured(RADAR, 12.0f);

	set_loops(15.0f, 16.0f);
	fake_ad4111_set(FAKE_NEVER_CONVERTS);
	measure();
	check_no_measurement(-ETIMEDOUT);

	fake_ad4111_reset();
	set_loops(15.0f, 16.0f);
	measure();
	check_measured(RADAR, 15.0f);
	check_measured(PRESSURE, 16.0f);
}

ZTEST(ad4111_spi, test_a_garbled_transfer_is_not_a_value)
{
	measure();
	fake_ad4111_set(FAKE_GARBLES_RESULTS);
	measure();
	check_no_measurement(-EBADMSG);

	fake_ad4111_set(FAKE_OK);
	measure();
	check_measured(RADAR, 12.0f);

	/* The chip refuses the write, so it goes on with the conversion before. */
	fake_ad4111_set(FAKE_GARBLES_THE_START);
	measure();
	check_no_measurement(-EIO);

	fake_ad4111_set(FAKE_OK);
	measure();
	check_measured(RADAR, 12.0f);
	check_measured(PRESSURE, 12.0f);
}

ZTEST(ad4111_spi, test_the_value_of_the_other_loop_is_not_taken)
{
	set_loops(6.0f, 18.0f);
	measure();
	fake_ad4111_set(FAKE_LOSES_THE_START);
	measure();
	check_no_measurement(-EIO);
}

static void hold_up(struct k_timer *timer)
{
	ARG_UNUSED(timer);
	/* Everything stands still for longer than one conversion. */
	k_busy_wait(70U * USEC_PER_MSEC);
}

ZTEST(ad4111_spi, test_a_round_that_is_held_up_never_mixes_up_the_loops)
{
	static K_TIMER_DEFINE(busy, hold_up, NULL);
	static const uint32_t moments_ms[] = {10U, 41U, 80U, 120U};

	set_loops(6.0f, 18.0f);
	measure();
	for (size_t i = 0U; i < ARRAY_SIZE(moments_ms); i++) {
		k_timer_start(&busy, K_MSEC(moments_ms[i]), K_FOREVER);
		measure();
		k_timer_stop(&busy);
		check_measured(RADAR, 6.0f);
		check_measured(PRESSURE, 18.0f);
	}
}

ZTEST(ad4111_spi, test_a_bus_that_is_not_ready_gives_no_value)
{
	struct device_state *state = fake_ad4111_bus()->state;

	state->initialized = false;
	measure();
	state->initialized = true;
	check_no_measurement(-ENODEV);
}
