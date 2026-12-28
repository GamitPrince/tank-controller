/* Read the 4-20 mA loops through the AD4111, over SPI. See ad4111_spi.h. */

#include "ad4111_spi.h"

#include <errno.h>
#include <string.h>

#include <zephyr/devicetree.h>
#include <zephyr/drivers/spi.h>
#include <zephyr/kernel.h>
#include <zephyr/sys/byteorder.h>
#include <zephyr/sys/crc.h>
#include <zephyr/sys/util.h>

#define CHIP DT_COMPAT_GET_ANY_STATUS_OKAY(tank_ad4111)

/* The first byte of a transfer: the register, and whether it is read. */
#define COMMAND_READ BIT(6)

/* Registers (datasheet table 23). All that are written have two bytes. */
#define REG_ADCMODE 0x01U
#define REG_IFMODE 0x02U
#define REG_DATA 0x04U
#define REG_ID 0x07U
#define REG_CHANNEL_0 0x10U
#define REG_SETUPCON_0 0x20U
#define REG_FILTCON_0 0x28U
#define REG_OFFSET_0 0x30U
#define REG_GAIN_0 0x38U
#define SETTING_BYTES 2U
#define REGISTER_BYTES_MAX 4U
#define COMMAND_BYTES 1U
#define CHECKSUM_BYTES 1U

/* Internal reference on, settled results only, converting continuously. */
#define ADCMODE_USED (BIT(15) | BIT(13))
/* The status byte after the data, a checksum, and DOUT held until CS goes high. */
#define IFMODE_USED (BIT(8) | BIT(6) | BIT(3))
/* Codes from 0 mA up, the internal reference, and no input buffers: they must
 * be off for a current input.
 */
#define SETUPCON_USED BIT(5)
/* 25 conversions a second, 62 dB against 50 and 60 Hz. */
#define FILTCON_USED (BIT(11) | (3U << 8))
#define CHANNEL_ON BIT(15)
/* The value of a channel register after a reset, switched off. */
#define CHANNEL_OFF 0x0001U
/* What the datasheet gives for the pair IINn+ and IINn-. */
#define CURRENT_INPUT(n) (((15U - (n)) << 5) | (8U + (n)))

#define CHECKSUM_POLYNOMIAL 0x07U

/* 64 clocks with the data line high, then 0.5 ms before the next transfer. */
#define RESET_BYTES 8U
#define RESET_MS 1
/* The reference takes 0.2 ms with the 100 nF of the datasheet. */
#define REFERENCE_MS 5
/* 40 ms, and 2.5 % more with the slowest clock of the chip. */
#define CONVERSION_MS 42

struct loop {
	uint8_t channel;
	/* The channel register's value while this loop is converted. */
	uint16_t selected;
};

/* The channel registers with the numbers of the signal list are used, so that
 * the status byte names the channel by the same number.
 */
#define LOOP(node)                                                                                 \
	{.channel = DT_PROP(node, channel),                                                        \
	 .selected = CHANNEL_ON | CURRENT_INPUT(DT_PROP(node, current_input))},

#define CHECK_LOOP(node)                                                                           \
	BUILD_ASSERT(                                                                              \
	    IN_RANGE(DT_PROP(node, channel), TANK_AD4111_CHANNEL_MIN, TANK_AD4111_CHANNEL_MAX),    \
	    "no such channel in the signal list");

DT_FOREACH_CHILD_STATUS_OKAY(CHIP, CHECK_LOOP)

static const struct loop loops[] = {DT_FOREACH_CHILD_STATUS_OKAY(CHIP, LOOP)};

/* The peripheral number stays 0, for the reason given in max31865_spi.c. */
static const struct spi_dt_spec spi = {
    .bus = DEVICE_DT_GET(DT_BUS(CHIP)),
    .config = {.frequency = DT_PROP(CHIP, spi_max_frequency),
	       .operation = SPI_MODE_CPOL | SPI_MODE_CPHA | SPI_WORD_SET(8),
	       .cs = SPI_CS_CONTROL_INIT(CHIP)}};

struct setting {
	uint8_t reg;
	uint8_t bytes;
	uint32_t mask;
	uint32_t value;
};

/* What the registers must hold between two rounds. Every chip has its own gain,
 * within these limits; the offset is not calibrated in the factory.
 */
static const struct setting settings[] = {
    {REG_ID, 2U, 0xFFF0U, 0x30D0U},
    {REG_IFMODE, 2U, 0xFFFFU, IFMODE_USED},
    {REG_ADCMODE, 2U, 0xFFFFU, ADCMODE_USED},
    {REG_SETUPCON_0, 2U, 0xFFFFU, SETUPCON_USED},
    {REG_FILTCON_0, 2U, 0xFFFFU, FILTCON_USED},
    {REG_OFFSET_0, 3U, 0xFFFFFFU, 0x800000U},
    {REG_GAIN_0, 3U, 0xF00000U, 0x500000U},
};

/* Send the bytes as one transfer and put what came back in their place. */
static int transfer(uint8_t *bytes, size_t count)
{
	const struct spi_buf buf = {.buf = bytes, .len = count};
	const struct spi_buf_set set = {.buffers = &buf, .count = 1U};

	return spi_transceive_dt(&spi, &set, &set);
}

static uint8_t checksum(const uint8_t *bytes, size_t count)
{
	return crc8(bytes, count, CHECKSUM_POLYNOMIAL, 0U, false);
}

static int write_reg(uint8_t reg, uint16_t value)
{
	uint8_t bytes[COMMAND_BYTES + SETTING_BYTES + CHECKSUM_BYTES] = {reg};

	sys_put_be16(value, &bytes[COMMAND_BYTES]);
	bytes[COMMAND_BYTES + SETTING_BYTES] = checksum(bytes, COMMAND_BYTES + SETTING_BYTES);
	return transfer(bytes, sizeof(bytes));
}

static int read_reg(uint8_t reg, uint8_t *value, size_t count)
{
	uint8_t bytes[COMMAND_BYTES + REGISTER_BYTES_MAX + CHECKSUM_BYTES] = {COMMAND_READ | reg};
	int err = transfer(bytes, COMMAND_BYTES + count + CHECKSUM_BYTES);

	if (err != 0) {
		return err;
	}
	/* The checksum covers the command too. */
	bytes[0] = COMMAND_READ | reg;
	if (checksum(bytes, COMMAND_BYTES + count) != bytes[COMMAND_BYTES + count]) {
		return -EBADMSG;
	}
	memcpy(value, &bytes[COMMAND_BYTES], count);
	return 0;
}

static int check_reg(const struct setting *expected)
{
	uint8_t bytes[REGISTER_BYTES_MAX] = {0};
	uint32_t value = 0U;
	int err = read_reg(expected->reg, bytes, expected->bytes);

	if (err != 0) {
		return err;
	}
	for (size_t i = 0U; i < expected->bytes; i++) {
		value = (value << BITS_PER_BYTE) | bytes[i];
	}
	return ((value & expected->mask) == expected->value) ? 0 : -EIO;
}

static int check_settings(void)
{
	int err = 0;

	for (size_t i = 0U; (i < ARRAY_SIZE(settings)) && (err == 0); i++) {
		err = check_reg(&settings[i]);
	}
	return err;
}

static int reset_chip(void)
{
	uint8_t ones[RESET_BYTES];
	/* The checksum is off after a reset, so this first write has none. */
	uint8_t bytes[COMMAND_BYTES + SETTING_BYTES] = {REG_IFMODE};
	int err;

	memset(ones, 0xFF, sizeof(ones));
	err = transfer(ones, sizeof(ones));
	if (err != 0) {
		return err;
	}
	k_msleep(RESET_MS);
	sys_put_be16(IFMODE_USED, &bytes[COMMAND_BYTES]);
	return transfer(bytes, sizeof(bytes));
}

static int set_up(void)
{
	int err = reset_chip();

	if (err == 0) {
		err = write_reg(REG_ADCMODE, ADCMODE_USED);
	}
	if (err == 0) {
		err = write_reg(REG_SETUPCON_0, SETUPCON_USED);
	}
	if (err == 0) {
		err = write_reg(REG_FILTCON_0, FILTCON_USED);
	}
	if (err == 0) {
		err = check_settings();
	}
	if (err == 0) {
		k_msleep(REFERENCE_MS);
	}
	return err;
}

static int set_channel(uint8_t channel, uint16_t value)
{
	const struct setting written = {REG_CHANNEL_0 + channel, SETTING_BYTES, 0xFFFFU, value};
	int err = write_reg(written.reg, value);

	return (err != 0) ? err : check_reg(&written);
}

/* Switch the loop's channel on and all others off, and start converting. */
static int start_conversion(const struct loop *loop)
{
	int err = set_channel(loop->channel, loop->selected);

	for (uint8_t channel = 0U; (channel <= TANK_AD4111_CHANNEL_MAX) && (err == 0); channel++) {
		if (channel != loop->channel) {
			err = set_channel(channel, CHANNEL_OFF);
		}
	}
	/* Writing the filter drops the conversion under way and starts a new one. */
	return (err != 0) ? err : write_reg(REG_FILTCON_0, FILTCON_USED);
}

static int measure(const struct loop *loop, struct tank_ad4111_reading *reading)
{
	/* Three bytes of data and the status. */
	uint8_t bytes[REGISTER_BYTES_MAX];
	int err = start_conversion(loop);

	if (err != 0) {
		return err;
	}
	k_msleep(CONVERSION_MS);
	err = read_reg(REG_DATA, bytes, sizeof(bytes));
	if (err != 0) {
		return err;
	}
	(void)tank_ad4111_decode(bytes, bytes[3], TANK_AD4111_FULL_SCALE_MA, reading);
	if (reading->not_ready) {
		return -ETIMEDOUT;
	}
	/* crc_error: the chip refused something written since the last round. */
	return ((reading->channel == loop->channel) && !reading->crc_error) ? 0 : -EIO;
}

static int measure_all(struct tank_ad4111_result *by_channel)
{
	static bool ready;
	int err = 0;

	if (!spi_is_ready_dt(&spi)) {
		return -ENODEV;
	}
	if (!ready) {
		err = set_up();
	}
	for (size_t i = 0U; (i < ARRAY_SIZE(loops)) && (err == 0); i++) {
		err = measure(&loops[i], &by_channel[loops[i].channel].reading);
	}
	if (err == 0) {
		err = check_settings();
	}
	ready = (err == 0);
	return err;
}

void tank_ad4111_spi_round(struct tank_ad4111_result *by_channel)
{
	int err;

	for (uint8_t channel = 0U; channel < TANK_AD4111_RESULTS; channel++) {
		by_channel[channel] = (struct tank_ad4111_result){
		    .err = -ENODEV, .reading = {.channel = channel, .not_ready = true}};
	}
	err = measure_all(by_channel);
	for (size_t i = 0U; i < ARRAY_SIZE(loops); i++) {
		struct tank_ad4111_result *result = &by_channel[loops[i].channel];

		result->err = err;
		if (err != 0) {
			result->reading = (struct tank_ad4111_reading){.channel = loops[i].channel,
								       .not_ready = true};
		}
	}
}
