/* A simulated AD4111. See fake_ad4111.h. */

#include "fake_ad4111.h"

#include <errno.h>
#include <string.h>

#include <zephyr/devicetree.h>
#include <zephyr/drivers/spi.h>
#include <zephyr/kernel.h>
#include <zephyr/sys/util.h>

#define SPI_NODE DT_NODELABEL(test_spi)
#define CHIP_SELECT 6
/* The FRDM's SPI unit has four chip selects of its own. */
#define PERIPHERAL_MAX 3U
#define SCLK_MAX_HZ 20000000U

enum reg {
	STATUS = 0x00,
	ADCMODE = 0x01,
	IFMODE = 0x02,
	DATA = 0x04,
	GPIOCON = 0x06,
	ID = 0x07,
	CH0 = 0x10,
	SETUPCON0 = 0x20,
	FILTCON0 = 0x28,
	OFFSET0 = 0x30,
	GAIN0 = 0x38,
	REGS = 0x40
};

#define CHANNELS 16U
#define FACTORY_GAIN 0x5A1230U
#define RESET_CLOCK_BYTES 8U
#define RESET_US 500
#define REFERENCE_US 200

#define CONVERSION_FASTEST_US 32
#define CODE_MAX 0xFFFFFFU
#define CODES_PER_MA (16777216.0f * 0.050f / 2.5f)

#define NOT_READY BIT(7)
#define ADC_ERROR BIT(6)
#define CRC_ERROR BIT(5)

static struct {
	enum fake_state state;
	float ma[FAKE_INPUTS];
	uint32_t regs[REGS];
	int64_t accessible_at_us;
	int64_t reference_on_at_us;
	int64_t conversion_ends_us;
	int32_t slower_permille;
	uint32_t converting;
	int64_t power_lost_at_us;
	int64_t flip_at_us;
	uint32_t flip_bits;
	uint8_t flip_reg;
	uint32_t resets;
} chip;

static int64_t now_us(void)
{
	return k_ticks_to_us_floor64(k_uptime_ticks());
}

static size_t width(uint8_t reg)
{
	if (reg == STATUS) {
		return 1U;
	}
	return ((reg == DATA) || (reg == 0x03) || (reg >= OFFSET0)) ? 3U : 2U;
}

uint8_t fake_ad4111_checksum(const uint8_t *bytes, size_t count)
{
	uint32_t rest = 0U;

	for (size_t bit = 0U; bit < (count + 1U) * 8U; bit++) {
		const uint32_t in =
		    (bit < count * 8U) ? (uint32_t)(bytes[bit / 8U] >> (7U - bit % 8U)) & 1U : 0U;

		rest = (rest << 1) | in;
		if ((rest & 0x100U) != 0U) {
			rest ^= 0x107U;
		}
	}
	return (uint8_t)rest;
}

static void set_defaults(void)
{
	memset(chip.regs, 0, sizeof(chip.regs));
	chip.regs[STATUS] = NOT_READY;
	chip.regs[ADCMODE] = 0x2000U;
	chip.regs[GPIOCON] = 0x0800U;
	chip.regs[ID] = (chip.state == FAKE_OTHER_CHIP) ? 0x3CD1U : 0x30D5U;
	for (uint8_t i = 0U; i < CHANNELS; i++) {
		chip.regs[CH0 + i] = (i == 0U) ? 0x8001U : 0x0001U;
	}
	for (uint8_t i = 0U; i < 8U; i++) {
		chip.regs[SETUPCON0 + i] = 0x1000U;
		chip.regs[FILTCON0 + i] = 0x0500U;
		chip.regs[OFFSET0 + i] = 0x800000U;
		chip.regs[GAIN0 + i] = FACTORY_GAIN;
	}
	chip.reference_on_at_us = INT64_MAX;
}

static uint32_t next_channel(uint32_t from)
{
	for (uint32_t i = 0U; i < CHANNELS; i++) {
		if ((chip.regs[CH0 + (from + i) % CHANNELS] & 0x8000U) != 0U) {
			return (from + i) % CHANNELS;
		}
	}
	return 0U;
}

static bool filter_is_on(void)
{
	return (chip.regs[FILTCON0] & 0x8860U) == 0x0800U;
}

static int64_t conversion_us(void)
{
	/* By the filter's number; the others are not in the datasheet. */
	static const int64_t filters_us[8] = {0, 0, 36670, 40000, 0, 50000, 60000, 0};
	const int64_t us =
	    filter_is_on() ? filters_us[(chip.regs[FILTCON0] >> 8) & 7U] : CONVERSION_FASTEST_US;

	return us * (1000 + chip.slower_permille) / 1000;
}

static void start_at(int64_t when_us)
{
	chip.converting = next_channel(0U);
	chip.regs[STATUS] |= NOT_READY;
	chip.conversion_ends_us = when_us + conversion_us();
}

static float selected_ma(void)
{
	static const uint32_t pairs[FAKE_INPUTS] = {0x1E8U, 0x1C9U, 0x1AAU, 0x18BU};

	for (size_t i = 0U; i < FAKE_INPUTS; i++) {
		if ((chip.regs[CH0 + chip.converting] & 0x3FFU) == pairs[i]) {
			return chip.ma[i];
		}
	}
	return 0.0f;
}

static void end_conversion(void)
{
	const bool reference_ok =
	    ((chip.regs[ADCMODE] & 0x8000U) != 0U) && ((chip.regs[SETUPCON0] & 0x30U) == 0x20U) &&
	    (chip.conversion_ends_us - conversion_us() - chip.reference_on_at_us >= REFERENCE_US);
	const bool bipolar = (chip.regs[SETUPCON0] & 0x1000U) != 0U;
	const float gain = (float)chip.regs[GAIN0] / (float)FACTORY_GAIN;
	float code = selected_ma() * CODES_PER_MA * gain;

	/* With the input buffers on, a current input is not accurate. */
	code = ((chip.regs[SETUPCON0] & 0x300U) != 0U) ? code * 1.05f : code;
	/* Without the filter there is hum in it. */
	code = filter_is_on() ? code : code * 1.02f;
	code = bipolar ? code / 2.0f + 8388608.0f : code;
	code = reference_ok ? code : 2.0f * (float)CODE_MAX;
	chip.regs[STATUS] = (chip.regs[STATUS] & CRC_ERROR) | chip.converting;
	if ((code < 0.0f) || (code > (float)CODE_MAX)) {
		chip.regs[STATUS] |= ADC_ERROR;
	}
	chip.regs[DATA] = (code < 0.0f) ? 0U : (code > (float)CODE_MAX) ? CODE_MAX : (uint32_t)code;
	chip.converting = next_channel(chip.converting + 1U);
	chip.conversion_ends_us += conversion_us();
}

static void power_up(int64_t when_us)
{
	set_defaults();
	chip.accessible_at_us = when_us + RESET_US;
	start_at(when_us);
}

/* Bring the chip to the present time. */
static void catch_up(void)
{
	const int64_t now = now_us();

	if ((chip.power_lost_at_us != 0) && (now >= chip.power_lost_at_us)) {
		power_up(chip.power_lost_at_us);
		chip.power_lost_at_us = 0;
	}
	if ((chip.flip_at_us != 0) && (now >= chip.flip_at_us)) {
		chip.regs[chip.flip_reg] ^= chip.flip_bits;
		chip.flip_at_us = 0;
	}
	while ((chip.state != FAKE_NEVER_CONVERTS) && (now >= chip.conversion_ends_us)) {
		end_conversion();
	}
}

static bool checksum_is_on(void)
{
	return (chip.regs[IFMODE] & 0x0CU) == 0x08U;
}

static void write_reg(uint8_t *bytes, size_t len)
{
	const uint8_t reg = bytes[0] & 0x3FU;
	const size_t count = width(reg);
	uint32_t value = 0U;

	if ((chip.state == FAKE_GARBLES_THE_START) && (reg == FILTCON0)) {
		bytes[1] ^= 0x01U;
	}
	if (len < 1U + count + (checksum_is_on() ? 1U : 0U)) {
		return;
	}
	if (checksum_is_on() && (fake_ad4111_checksum(bytes, 1U + count) != bytes[1U + count])) {
		chip.regs[STATUS] |= CRC_ERROR;
		return;
	}
	for (size_t i = 0U; i < count; i++) {
		value = (value << 8) | bytes[1U + i];
	}
	if ((reg == ADCMODE) && ((value & 0x8000U) != 0U) &&
	    ((chip.regs[ADCMODE] & 0x8000U) == 0U)) {
		chip.reference_on_at_us = now_us();
	}
	if ((chip.state == FAKE_LOSES_THE_START) && (reg == FILTCON0)) {
		return;
	}
	if ((reg != STATUS) && (reg != DATA) && (reg != ID)) {
		chip.regs[reg] = value;
	}
	if ((reg == ADCMODE) || (reg == FILTCON0)) {
		start_at(now_us());
	}
}

static void read_reg(uint8_t *bytes, size_t len)
{
	const uint8_t reg = bytes[0] & 0x3FU;
	uint8_t answer[8] = {bytes[0]};
	size_t count = 1U;

	for (size_t i = width(reg); i > 0U; i--) {
		answer[count++] = (uint8_t)(chip.regs[reg] >> (8U * (i - 1U)));
	}
	if ((reg == DATA) && ((chip.regs[IFMODE] & 0x40U) != 0U)) {
		answer[count++] = (uint8_t)chip.regs[STATUS];
	}
	if (checksum_is_on()) {
		answer[count] = fake_ad4111_checksum(answer, count);
		count++;
	}
	if (reg == DATA) {
		answer[2] ^= (chip.state == FAKE_GARBLES_RESULTS) ? 0x10U : 0U;
		chip.regs[STATUS] |= NOT_READY;
	}
	/* Beyond the answer the line shows that there is no new result. */
	memset(bytes, 0xFF, len);
	memcpy(&bytes[1], &answer[1], MIN(len, count) - 1U);
}

static bool all_ones(const uint8_t *bytes, size_t len)
{
	for (size_t i = 0U; i < len; i++) {
		if (bytes[i] != 0xFFU) {
			return false;
		}
	}
	return len >= RESET_CLOCK_BYTES;
}

static void exchange(uint8_t *bytes, size_t len)
{
	catch_up();
	if (all_ones(bytes, len)) {
		chip.resets++;
		power_up(now_us());
	} else if ((now_us() < chip.accessible_at_us) || ((bytes[0] & 0x80U) != 0U)) {
		memset(bytes, 0xFF, len);
	} else if ((bytes[0] & 0x40U) != 0U) {
		read_reg(bytes, len);
	} else {
		write_reg(bytes, len);
		memset(bytes, 0xFF, len);
	}
}

static int fake_transceive(const struct device *dev, const struct spi_config *config,
			   const struct spi_buf_set *tx, const struct spi_buf_set *rx)
{
	uint8_t *bytes = rx->buffers[0].buf;
	const size_t len = rx->buffers[0].len;

	ARG_UNUSED(dev);
	if (!config->cs.cs_is_gpio ||
	    (config->cs.gpio.pin != DT_GPIO_PIN_BY_IDX(SPI_NODE, cs_gpios, CHIP_SELECT)) ||
	    (config->peripheral > PERIPHERAL_MAX) || (config->frequency > SCLK_MAX_HZ) ||
	    (config->operation != (SPI_MODE_CPOL | SPI_MODE_CPHA | SPI_WORD_SET(8))) ||
	    (tx->count != 1U) || (rx->count != 1U)) {
		return -EINVAL;
	}
	memmove(bytes, tx->buffers[0].buf, tx->buffers[0].len);
	switch (chip.state) {
	case FAKE_TRANSFER_FAILS:
		return -ECANCELED;
	case FAKE_MISSING_LOW:
	case FAKE_MISSING_HIGH:
		memset(bytes, (chip.state == FAKE_MISSING_LOW) ? 0x00 : 0xFF, len);
		return 0;
	default:
		exchange(bytes, len);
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

void fake_ad4111_reset(void)
{
	memset(&chip, 0, sizeof(chip));
	for (size_t i = 0U; i < FAKE_INPUTS; i++) {
		chip.ma[i] = 12.0f;
	}
	power_up(now_us());
}

void fake_ad4111_set(enum fake_state state)
{
	chip.state = state;
}

void fake_ad4111_set_ma(size_t input, float ma)
{
	catch_up();
	chip.ma[input] = ma;
}

void fake_ad4111_set_clock_error(int32_t slower_permille)
{
	chip.slower_permille = slower_permille;
}

void fake_ad4111_lose_power_in(uint32_t delay_ms)
{
	chip.power_lost_at_us = now_us() + (int64_t)delay_ms * USEC_PER_MSEC;
}

void fake_ad4111_flip_in(uint32_t delay_ms, uint8_t reg, uint32_t bits)
{
	chip.flip_at_us = now_us() + (int64_t)delay_ms * USEC_PER_MSEC;
	chip.flip_reg = reg;
	chip.flip_bits = bits;
}

uint32_t fake_ad4111_reg(uint8_t reg)
{
	return chip.regs[reg];
}

uint32_t fake_ad4111_resets(void)
{
	return chip.resets;
}

const struct device *fake_ad4111_bus(void)
{
	return DEVICE_DT_GET(SPI_NODE);
}
