/*
 * ztest suite for the pin reader (S-170) on simulated GPIO ports: each channel
 * follows its own pin and no other, a loose wire reads as alarm or as not
 * running, a pin that cannot be set up or read never reads as healthy, and
 * every pin is an input.
 */

#include <errno.h>

#include <zephyr/drivers/gpio.h>
#include <zephyr/drivers/gpio/gpio_emul.h>
#include <zephyr/ztest.h>

#include "alarm_input.h"
#include "digital_inputs.h"
#include "equipment_status.h"

#define CONTACTS 15U
#define SAMPLE_MS 10U
/* Longer than the longest debounce (5 s) and the longest live window (9 s). */
#define HOLD_MS 10000U
#define ALARM_ON_FLAKY_PORT 15U
#define EQUIPMENT_ON_FLAKY_PORT 9U
#define CHANNEL_WITHOUT_PIN 16U

/* The pins app.overlay gives channels 1 to 15; entry 0 is not used. */
static const uint8_t pin_of[CONTACTS + 1U] = {0U,  14U, 22U, 0U,  1U,  16U, 17U, 19U,
					      20U, 21U, 15U, 28U, 29U, 30U, 31U, 23U};

static const struct device *const port = DEVICE_DT_GET(DT_NODELABEL(gpio0));
static struct tank_level_switch contacts[CONTACTS];
static uint32_t now_ms;

/* A GPIO port that fails when the test says so. Its pins still read low then,
 * which would mean "healthy" to code that missed the error.
 */
static int flaky_error;
static gpio_port_value_t flaky_levels;
static gpio_flags_t flaky_flags[32];

static int flaky_configure(const struct device *dev, gpio_pin_t pin, gpio_flags_t flags)
{
	ARG_UNUSED(dev);
	flaky_flags[pin] = flags;
	return flaky_error;
}

static int flaky_get_raw(const struct device *dev, gpio_port_value_t *value)
{
	ARG_UNUSED(dev);
	*value = (flaky_error == 0) ? flaky_levels : 0U;
	return flaky_error;
}

static struct gpio_driver_data flaky_data;
static const struct gpio_driver_config flaky_config = {.port_pin_mask = UINT32_MAX};
static DEVICE_API(gpio, flaky_api) = {.pin_configure = flaky_configure,
				      .port_get_raw = flaky_get_raw};
DEVICE_DT_DEFINE(DT_NODELABEL(flaky_gpio), NULL, NULL, &flaky_data, &flaky_config, POST_KERNEL,
		 CONFIG_GPIO_INIT_PRIORITY, &flaky_api);

static bool on_flaky_port(uint32_t channel)
{
	return (channel == ALARM_ON_FLAKY_PORT) || (channel == EQUIPMENT_ON_FLAKY_PORT);
}

/* Connect a channel's pin to ground, as a closed contact does, or let it go. */
static void ground(uint32_t channel, bool grounded)
{
	if (on_flaky_port(channel)) {
		WRITE_BIT(flaky_levels, pin_of[channel], !grounded);
	} else {
		zassert_ok(gpio_emul_input_set(port, pin_of[channel], grounded ? 0 : 1));
	}
}

/* Channels 1, 2 and 10 to 15 are normally closed, 3 to 9 normally open. */
static enum tank_switch_state expected(uint32_t channel, bool grounded)
{
	const bool normally_closed = (channel <= 2U) || (channel >= 10U);

	return (normally_closed != grounded) ? TANK_SWITCH_ASSERTED : TANK_SWITCH_CLEAR;
}

static void sample_all(void)
{
	const uint32_t end_ms = now_ms + HOLD_MS;

	while (now_ms < end_ms) {
		now_ms += SAMPLE_MS;
		for (size_t i = 0U; i < CONTACTS; i++) {
			(void)tank_digital_inputs_sample(&contacts[i], now_ms);
		}
	}
}

/* The state a record would show as live, or unknown. */
static enum tank_switch_state live_state(const struct tank_level_switch *sw)
{
	struct tank_level_switch_status st;

	zassert_ok(tank_level_switch_status(sw, now_ms, &st));
	return st.live ? st.state : TANK_SWITCH_UNKNOWN;
}

static struct tank_level_switch *contact_on(uint32_t channel)
{
	for (size_t i = 0U; i < CONTACTS; i++) {
		if (contacts[i].config.channel == channel) {
			return &contacts[i];
		}
	}
	zassert_unreachable("no contact on channel %u", channel);
	return NULL;
}

static size_t add(size_t first, size_t count,
		  const struct tank_level_switch_config *(*config_at)(size_t index))
{
	zassert_true(first + count <= CONTACTS);
	for (size_t i = 0U; i < count; i++) {
		zassert_ok(tank_level_switch_init(&contacts[first + i], config_at(i)));
	}
	return first + count;
}

static void before_each(void *fixture)
{
	size_t n = 0U;

	ARG_UNUSED(fixture);
	n = add(n, tank_level_switch_config_count(), tank_level_switch_config_at);
	n = add(n, tank_alarm_input_config_count(), tank_alarm_input_config_at);
	n = add(n, tank_equipment_status_config_count(), tank_equipment_status_config_at);
	zassert_equal(n, CONTACTS);
	flaky_error = 0;
	flaky_levels = UINT32_MAX;
	/* The simulated pull-ups let every other pin read as a loose wire. */
	zassert_ok(tank_digital_inputs_init());
}

ZTEST_SUITE(digital_inputs, NULL, NULL, before_each, NULL, NULL);

ZTEST(digital_inputs, test_a_loose_wire_reads_as_alarm_or_not_running)
{
	sample_all();
	for (uint32_t channel = 1U; channel <= CONTACTS; channel++) {
		zassert_equal(live_state(contact_on(channel)), expected(channel, false),
			      "channel %u", channel);
	}
}

ZTEST(digital_inputs, test_each_channel_follows_its_own_pin_and_no_other)
{
	for (uint32_t grounded = 1U; grounded <= CONTACTS; grounded++) {
		ground(grounded, true);
		sample_all();
		for (uint32_t channel = 1U; channel <= CONTACTS; channel++) {
			zassert_equal(live_state(contact_on(channel)),
				      expected(channel, channel == grounded),
				      "channel %u with channel %u grounded", channel, grounded);
		}
		ground(grounded, false);
	}
}

ZTEST(digital_inputs, test_every_pin_is_an_input_with_a_pull_up)
{
	const gpio_flags_t direction_and_pull = GPIO_INPUT | GPIO_OUTPUT | GPIO_PULL_UP;

	for (uint32_t channel = 1U; channel <= CONTACTS; channel++) {
		gpio_flags_t flags = flaky_flags[pin_of[channel]];

		if (!on_flaky_port(channel)) {
			zassert_ok(gpio_emul_flags_get(port, pin_of[channel], &flags));
		}
		zassert_equal(flags & direction_and_pull, GPIO_INPUT | GPIO_PULL_UP, "channel %u",
			      channel);
	}
}

/* Every contact whose pin works has its right state, the two others have none. */
static void check_only_flaky_port_is_lost(void)
{
	for (uint32_t channel = 1U; channel <= CONTACTS; channel++) {
		zassert_equal(live_state(contact_on(channel)),
			      on_flaky_port(channel) ? TANK_SWITCH_UNKNOWN
						     : expected(channel, false),
			      "channel %u", channel);
	}
}

ZTEST(digital_inputs, test_a_pin_that_cannot_be_set_up_has_no_state)
{
	flaky_error = -EIO;
	zassert_equal(tank_digital_inputs_init(), -EIO);
	/* Reading would work now, but the pin was never set up. */
	flaky_error = 0;
	zassert_equal(tank_digital_inputs_sample(contact_on(ALARM_ON_FLAKY_PORT), now_ms), -ENODEV);
	sample_all();
	check_only_flaky_port_is_lost();

	zassert_ok(tank_digital_inputs_init(), "a later try can succeed");
	sample_all();
	zassert_equal(live_state(contact_on(ALARM_ON_FLAKY_PORT)),
		      expected(ALARM_ON_FLAKY_PORT, false));
}

ZTEST(digital_inputs, test_a_pin_that_cannot_be_read_stops_being_live)
{
	ground(ALARM_ON_FLAKY_PORT, true);
	sample_all();
	zassert_equal(live_state(contact_on(ALARM_ON_FLAKY_PORT)), TANK_SWITCH_CLEAR);

	flaky_error = -EIO;
	zassert_equal(tank_digital_inputs_sample(contact_on(ALARM_ON_FLAKY_PORT), now_ms), -EIO);
	sample_all();
	check_only_flaky_port_is_lost();
}

ZTEST(digital_inputs, test_a_channel_without_a_pin_is_refused)
{
	struct tank_level_switch sw = *contact_on(1U);

	zassert_equal(tank_digital_inputs_sample(NULL, now_ms), -EINVAL);
	sw.config.channel = 0U;
	zassert_equal(tank_digital_inputs_sample(&sw, now_ms), -ENODEV);
	sw.config.channel = CHANNEL_WITHOUT_PIN;
	zassert_equal(tank_digital_inputs_sample(&sw, now_ms), -ENODEV);
	sw.config.channel = UINT8_MAX;
	zassert_equal(tank_digital_inputs_sample(&sw, now_ms), -ENODEV);
}
