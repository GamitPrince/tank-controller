/* Read the optocoupler inputs from the board's pins. See digital_inputs.h. */

#include "digital_inputs.h"

#include <errno.h>

#include <zephyr/devicetree.h>
#include <zephyr/drivers/gpio.h>
#include <zephyr/sys/util.h>

/* The optocoupler board's channels are numbered 1 to 16, as in the signal list. */
#define CHANNEL_MAX 16U

#define INPUTS_NODE DT_COMPAT_GET_ANY_STATUS_OKAY(tank_digital_inputs)
#define PIN_OF_CHANNEL(node_id) [DT_PROP(node_id, channel)] = GPIO_DT_SPEC_GET(node_id, gpios),

/* Two inputs that name the same channel must not build. */
#pragma GCC diagnostic push
#pragma GCC diagnostic error "-Woverride-init"
/* The pin of each channel, by channel number. A channel without one has no port. */
static const struct gpio_dt_spec pins[CHANNEL_MAX + 1U] = {
    DT_FOREACH_CHILD_STATUS_OKAY(INPUTS_NODE, PIN_OF_CHANNEL)};
#pragma GCC diagnostic pop

/* One bit for each channel whose pin is set up. */
static uint32_t ready_channels;

static int set_up(const struct gpio_dt_spec *pin)
{
	if (!gpio_is_ready_dt(pin)) {
		return -ENODEV;
	}
	return gpio_pin_configure_dt(pin, GPIO_INPUT);
}

int tank_digital_inputs_init(void)
{
	int first_error = 0;

	ready_channels = 0U;
	for (uint32_t channel = 1U; channel <= CHANNEL_MAX; channel++) {
		int err;

		if (pins[channel].port == NULL) {
			continue;
		}
		err = set_up(&pins[channel]);
		if (err == 0) {
			ready_channels |= BIT(channel);
		} else if (first_error == 0) {
			first_error = err;
		}
	}
	return first_error;
}

int tank_digital_inputs_sample(struct tank_level_switch *sw, uint32_t now_ms)
{
	uint32_t channel;
	int energised;

	if (sw == NULL) {
		return -EINVAL;
	}
	channel = sw->config.channel;
	if ((channel > CHANNEL_MAX) || ((ready_channels & BIT(channel)) == 0U)) {
		return -ENODEV;
	}
	energised = gpio_pin_get_dt(&pins[channel]);
	if (energised < 0) {
		return energised;
	}
	return tank_level_switch_sample(sw, energised != 0, now_ms);
}
