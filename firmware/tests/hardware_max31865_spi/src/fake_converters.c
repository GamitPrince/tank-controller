/* Six simulated MAX31865 converters. See fake_converters.h. */

#include "fake_converters.h"

#include <errno.h>
#include <string.h>

#include <zephyr/devicetree.h>
#include <zephyr/drivers/spi.h>
#include <zephyr/kernel.h>
#include <zephyr/sys/util.h>

#define SPI_NODE DT_NODELABEL(test_spi)
#define CONVERTERS 6U
/* The FRDM's SPI unit has four chip selects of its own. */
#define PERIPHERAL_MAX 3U

#define CONFIG_CURRENT BIT(7)
#define CONFIG_ONE_SHOT BIT(5)
#define CONFIG_3_WIRE BIT(4)
#define CONFIG_CYCLE (BIT(3) | BIT(2))
#define CONFIG_CYCLE_AUTO BIT(2)
#define CONFIG_CLEAR BIT(1)
#define CONFIG_50_HZ BIT(0)
#define FAULT_HIGH BIT(7)
#define FAULT_LOW BIT(6)
#define FAULT_REFIN_HIGH BIT(5)
#define FAULT_RTDIN_LOW BIT(3)
#define CODE_MAX 32767U

/* The longest times of the datasheet. */
#define SETTLE_US 10000
#define CYCLE_US 600
#define MEASURE_50_HZ_US 66000
#define MEASURE_60_HZ_US 55000

enum reg { CONFIG = 0, RTD_MSB, RTD_LSB, HIGH_MSB, HIGH_LSB, LOW_MSB, LOW_LSB, FAULTS, REGS };

struct fake_converter {
	enum fake_state state;
	float ohms;
	uint8_t regs[REGS];
	int64_t on_since_us;
	int64_t cycle_ends_us;
	int64_t measure_ends_us;
	int64_t power_lost_at_us;
	int64_t on_total_us;
	bool settled;
};

static struct fake_converter chips[CONVERTERS];
static const uint8_t power_on[REGS] = {[HIGH_MSB] = 0xFFU, [HIGH_LSB] = 0xFFU};
static const uint8_t cs_pins[CONVERTERS] = {
    DT_GPIO_PIN_BY_IDX(SPI_NODE, cs_gpios, 0), DT_GPIO_PIN_BY_IDX(SPI_NODE, cs_gpios, 1),
    DT_GPIO_PIN_BY_IDX(SPI_NODE, cs_gpios, 2), DT_GPIO_PIN_BY_IDX(SPI_NODE, cs_gpios, 3),
    DT_GPIO_PIN_BY_IDX(SPI_NODE, cs_gpios, 4), DT_GPIO_PIN_BY_IDX(SPI_NODE, cs_gpios, 5)};

static int64_t now_us(void)
{
	return k_ticks_to_us_floor64(k_uptime_ticks());
}

static uint16_t limit_code(const struct fake_converter *c, enum reg msb)
{
	return (uint16_t)(((uint32_t)c->regs[msb] << 7) | (c->regs[msb + 1] >> 1));
}

static uint32_t measured_code(const struct fake_converter *c)
{
	const uint32_t code = (uint32_t)(c->ohms / FAKE_RREF_OHMS * 32768.0f + 0.5f);

	if (!c->settled) {
		return code / 2U;
	}
	switch (c->state) {
	case FAKE_BROKEN_FORCE_PLUS:
		return CODE_MAX;
	case FAKE_BROKEN_SENSE_MINUS:
		return 0U;
	default:
		return code;
	}
}

static void end_measurement(struct fake_converter *c)
{
	const uint32_t code = measured_code(c);

	if (code >= limit_code(c, HIGH_MSB)) {
		c->regs[FAULTS] |= FAULT_HIGH;
	}
	if (code <= limit_code(c, LOW_MSB)) {
		c->regs[FAULTS] |= FAULT_LOW;
	}
	c->regs[RTD_MSB] = (uint8_t)(code >> 7);
	c->regs[RTD_LSB] = (uint8_t)(code << 1) | ((c->regs[FAULTS] != 0U) ? 1U : 0U);
	c->regs[CONFIG] &= (uint8_t)~CONFIG_ONE_SHOT;
}

static void end_cycle(struct fake_converter *c)
{
	c->regs[CONFIG] &= (uint8_t)~CONFIG_CYCLE;
	if (c->state == FAKE_BROKEN_FORCE_PLUS) {
		c->regs[FAULTS] |= FAULT_REFIN_HIGH | FAULT_RTDIN_LOW;
	} else if (c->state == FAKE_BROKEN_FORCE_MINUS) {
		c->regs[FAULTS] |= FAULT_REFIN_HIGH;
	}
}

/* Bring the converter to the present time. */
static void catch_up(struct fake_converter *c)
{
	if ((c->power_lost_at_us != 0) && (now_us() >= c->power_lost_at_us)) {
		c->power_lost_at_us = 0;
		memcpy(c->regs, power_on, sizeof(c->regs));
	}
	if (((c->regs[CONFIG] & CONFIG_CYCLE) != 0U) && (now_us() >= c->cycle_ends_us)) {
		end_cycle(c);
	}
	if (((c->regs[CONFIG] & CONFIG_ONE_SHOT) != 0U) && (now_us() >= c->measure_ends_us) &&
	    (c->state != FAKE_DOES_NOT_END)) {
		end_measurement(c);
	}
}

static void write_config(struct fake_converter *c, uint8_t value)
{
	const bool was_on = (c->regs[CONFIG] & CONFIG_CURRENT) != 0U;
	const bool on = (value & CONFIG_CURRENT) != 0U;

	if (on && !was_on) {
		c->on_since_us = now_us();
	} else if (!on && was_on) {
		c->on_total_us += now_us() - c->on_since_us;
	}
	if ((value & CONFIG_CLEAR) != 0U) {
		c->regs[FAULTS] = 0U;
		value &= (uint8_t)~CONFIG_CLEAR;
	}
	if ((value & CONFIG_CYCLE) == CONFIG_CYCLE_AUTO) {
		c->cycle_ends_us = now_us() + CYCLE_US;
	}
	if ((value & CONFIG_ONE_SHOT) != 0U) {
		if (c->state == FAKE_DOES_NOT_START) {
			value &= (uint8_t)~CONFIG_ONE_SHOT;
		}
		c->settled = on && (now_us() - c->on_since_us >= SETTLE_US);
		c->measure_ends_us = now_us() + (((value & CONFIG_50_HZ) != 0U) ? MEASURE_50_HZ_US
										: MEASURE_60_HZ_US);
	}
	c->regs[CONFIG] = value;
}

/* The first byte is the address, and the chip counts on from there. */
static void exchange(struct fake_converter *c, uint8_t *bytes, size_t len)
{
	const bool write = (bytes[0] & 0x80U) != 0U;
	size_t reg = bytes[0] & 0x7FU;

	catch_up(c);
	bytes[0] = 0U;
	for (size_t i = 1U; (i < len) && (reg < REGS); i++, reg++) {
		if (!write) {
			bytes[i] = c->regs[reg];
		} else if (reg == CONFIG) {
			write_config(c, bytes[i]);
		} else if ((reg >= HIGH_MSB) && (reg <= LOW_LSB)) {
			c->regs[reg] = bytes[i];
		}
	}
}

static struct fake_converter *selected_by(const struct spi_config *config)
{
	for (size_t i = 0U; i < CONVERTERS; i++) {
		if (config->cs.cs_is_gpio && (config->cs.gpio.pin == cs_pins[i])) {
			return &chips[i];
		}
	}
	return NULL;
}

static int fake_transceive(const struct device *dev, const struct spi_config *config,
			   const struct spi_buf_set *tx, const struct spi_buf_set *rx)
{
	struct fake_converter *c = selected_by(config);
	uint8_t *bytes = rx->buffers[0].buf;

	ARG_UNUSED(dev);
	if ((c == NULL) || (config->peripheral > PERIPHERAL_MAX) || (tx->count != 1U) ||
	    (rx->count != 1U) || (config->operation != (SPI_MODE_CPHA | SPI_WORD_SET(8)))) {
		return -EINVAL;
	}
	memmove(bytes, tx->buffers[0].buf, tx->buffers[0].len);
	switch (c->state) {
	case FAKE_TRANSFER_FAILS:
		return -ECANCELED;
	case FAKE_MISSING_LOW:
	case FAKE_MISSING_HIGH:
		memset(bytes, (c->state == FAKE_MISSING_LOW) ? 0x00 : 0xFF, rx->buffers[0].len);
		return 0;
	default:
		exchange(c, bytes, rx->buffers[0].len);
		if ((c->state == FAKE_GARBLES_RESULTS) && (rx->buffers[0].len > REGS)) {
			bytes[1U + CONFIG] ^= CONFIG_3_WIRE;
		}
		return 0;
	}
}

static int fake_release(const struct device *dev, const struct spi_config *config)
{
	ARG_UNUSED(dev);
	ARG_UNUSED(config);
	return 0;
}

static DEVICE_API(spi, fake_api) = {.transceive = fake_transceive, .release = fake_release};

DEVICE_DT_DEFINE(SPI_NODE, NULL, NULL, NULL, NULL, POST_KERNEL, 50, &fake_api);

void fake_converters_reset(void)
{
	for (size_t i = 0U; i < CONVERTERS; i++) {
		chips[i] = (struct fake_converter){.ohms = 100.0f};
		memcpy(chips[i].regs, power_on, sizeof(power_on));
	}
}

void fake_converter_set(uint32_t cs, enum fake_state state)
{
	chips[cs - 1U].state = state;
}

void fake_converter_set_ohms(uint32_t cs, float ohms)
{
	chips[cs - 1U].ohms = ohms;
}

void fake_converter_lose_power_in(uint32_t cs, uint32_t delay_ms)
{
	chips[cs - 1U].power_lost_at_us = now_us() + (int64_t)delay_ms * USEC_PER_MSEC;
}

uint8_t fake_converter_config(uint32_t cs)
{
	return chips[cs - 1U].regs[CONFIG];
}

uint32_t fake_converter_current_on_ms(uint32_t cs)
{
	return (uint32_t)(chips[cs - 1U].on_total_us / USEC_PER_MSEC);
}

const struct device *fake_converters_bus(void)
{
	return DEVICE_DT_GET(SPI_NODE);
}
