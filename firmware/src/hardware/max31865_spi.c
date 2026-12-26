/* Measure with all MAX31865 converters at once, over SPI. See max31865_spi.h. */

#include "max31865_spi.h"

#include <errno.h>
#include <string.h>

#include <zephyr/devicetree.h>
#include <zephyr/drivers/spi.h>
#include <zephyr/kernel.h>
#include <zephyr/sys/util.h>

/* Registers (datasheet table 1). To write one, bit 7 of its address is set. */
#define REG_CONFIG 0x00U
#define REG_LIMITS 0x03U
#define REG_WRITE 0x80U

/* Where the registers are when all of them are read from REG_CONFIG on. */
#define AT_CONFIG 0U
#define AT_RTD 1U
#define AT_LIMITS 3U
#define AT_FAULT 7U
#define REG_COUNT 8U

/* Bits of the configuration register (datasheet table 2). */
#define CONFIG_CURRENT_ON BIT(7)
#define CONFIG_MEASURE_ONCE BIT(5) /* The converter clears it at the end. */
#define CONFIG_3_WIRE BIT(4)
#define CONFIG_FIND_FAULTS BIT(2) /* One look for broken wires. */
#define CONFIG_CLEAR_FAULTS BIT(1)
#define CONFIG_50_HZ BIT(0)

/* The module's input filter settles in this time. */
#define SETTLE_MS 10
/* A look for broken wires takes 0.6 ms. */
#define FIND_FAULTS_MS 1
/* A measurement takes at most 66 ms with the 50 Hz filter, 55 ms with 60 Hz. */
#define MEASURE_MS 70

/* The high and the low limit, two bytes each. */
#define LIMIT_BYTES 4U

struct converter {
	struct spi_dt_spec spi;
	float rref_ohms;
	/* The wiring and filter bits, the same in every step. */
	uint8_t settings;
	uint8_t limits[LIMIT_BYTES];
};

/* A 15-bit code as the registers hold it: shifted left by one, high byte first. */
#define CODE_BYTES(code) (uint8_t)((code) >> 7), (uint8_t)((code) << 1)

/* In the devicetree they count from 0, in the signal list from 1. */
#define CHIP_SELECT(node_id) (DT_REG_ADDR(node_id) + 1U)

#define SETTINGS(node_id)                                                                          \
	((DT_PROP(node_id, maxim_3_wire) ? CONFIG_3_WIRE : 0U) |                                   \
	 (DT_PROP(node_id, filter_50hz) ? CONFIG_50_HZ : 0U))

/*
 * The SPI peripheral number stays 0: the FRDM's SPI unit refuses the numbers of
 * chip selects 5 and 6, and the chip select is a GPIO whatever the number is.
 */
#define SPI_SPEC(node_id)                                                                          \
	{                                                                                          \
		.bus = DEVICE_DT_GET(DT_BUS(node_id)),                                             \
		.config = {.frequency = DT_PROP(node_id, spi_max_frequency),                       \
			   .operation = SPI_MODE_CPHA | SPI_WORD_SET(8),                           \
			   .cs = SPI_CS_CONTROL_INIT(node_id)}                                     \
	}

#define CONVERTER(node_id)                                                                         \
	[CHIP_SELECT(node_id)] = {.spi = SPI_SPEC(node_id),                                        \
				  .rref_ohms = (float)DT_PROP(node_id, resistance_reference),      \
				  .settings = SETTINGS(node_id),                                   \
				  .limits = {CODE_BYTES(DT_PROP(node_id, high_threshold)),         \
					     CODE_BYTES(DT_PROP(node_id, low_threshold))}},

/* The converters by chip select number. One that the board lacks has no bus. */
static const struct converter converters[TANK_MAX31865_RESULTS] = {
    DT_FOREACH_STATUS_OKAY(maxim_max31865, CONVERTER)};

/* Send the bytes as one transfer and put what came back in their place. */
static int transfer(const struct converter *c, uint8_t *bytes, size_t count)
{
	const struct spi_buf buf = {.buf = bytes, .len = count};
	const struct spi_buf_set set = {.buffers = &buf, .count = 1U};

	return spi_transceive_dt(&c->spi, &set, &set);
}

static int write_config(const struct converter *c, uint8_t bits)
{
	uint8_t bytes[] = {REG_WRITE | REG_CONFIG, c->settings | bits};

	return transfer(c, bytes, sizeof(bytes));
}

static int prepare(const struct converter *c, struct tank_max31865_reading *reading)
{
	uint8_t bytes[1U + LIMIT_BYTES] = {REG_WRITE | REG_LIMITS};
	int err;

	ARG_UNUSED(reading);
	memcpy(&bytes[1], c->limits, LIMIT_BYTES);
	err = transfer(c, bytes, sizeof(bytes));
	if (err != 0) {
		return err;
	}
	return write_config(c, CONFIG_CURRENT_ON | CONFIG_CLEAR_FAULTS);
}

static int look_for_broken_wires(const struct converter *c, struct tank_max31865_reading *reading)
{
	ARG_UNUSED(reading);
	return write_config(c, CONFIG_CURRENT_ON | CONFIG_FIND_FAULTS);
}

static int start_measurement(const struct converter *c, struct tank_max31865_reading *reading)
{
	const uint8_t started = c->settings | CONFIG_CURRENT_ON | CONFIG_MEASURE_ONCE;
	uint8_t bytes[2] = {REG_CONFIG};
	int err = write_config(c, CONFIG_CURRENT_ON | CONFIG_MEASURE_ONCE);

	ARG_UNUSED(reading);
	if (err == 0) {
		err = transfer(c, bytes, sizeof(bytes));
	}
	if (err != 0) {
		return err;
	}
	return (bytes[1] == started) ? 0 : -EIO;
}

static int read_measurement(const struct converter *c, struct tank_max31865_reading *reading)
{
	uint8_t bytes[1U + REG_COUNT] = {REG_CONFIG};
	const uint8_t *regs = &bytes[1];
	int err = transfer(c, bytes, sizeof(bytes));

	if (err != 0) {
		return err;
	}
	if ((regs[AT_CONFIG] & CONFIG_MEASURE_ONCE) != 0U) {
		return -ETIMEDOUT;
	}
	if ((regs[AT_CONFIG] != (c->settings | CONFIG_CURRENT_ON)) ||
	    (memcmp(&regs[AT_LIMITS], c->limits, LIMIT_BYTES) != 0)) {
		return -EIO;
	}
	return tank_max31865_decode(regs[AT_RTD], regs[AT_RTD + 1U], regs[AT_FAULT], c->rref_ohms,
				    reading);
}

typedef int (*step_fn)(const struct converter *c, struct tank_max31865_reading *reading);

/* One step with every converter that has not failed in this round. */
static void each_converter(struct tank_max31865_result *by_chip_select, step_fn step)
{
	for (size_t cs = TANK_MAX31865_CHIP_SELECT_MIN; cs < TANK_MAX31865_RESULTS; cs++) {
		struct tank_max31865_result *result = &by_chip_select[cs];

		if (result->err == 0) {
			result->err = step(&converters[cs], &result->reading);
		}
	}
}

/* Switch the currents off, and leave no half-read value behind an error. */
static void finish(struct tank_max31865_result *by_chip_select)
{
	for (size_t cs = 0U; cs < TANK_MAX31865_RESULTS; cs++) {
		struct tank_max31865_result *result = &by_chip_select[cs];

		if (result->err != -ENODEV) {
			(void)write_config(&converters[cs], 0U);
		}
		if (result->err != 0) {
			result->reading = (struct tank_max31865_reading){.fault_bit = true};
		}
	}
}

void tank_max31865_spi_round(struct tank_max31865_result *by_chip_select)
{
	for (size_t cs = 0U; cs < TANK_MAX31865_RESULTS; cs++) {
		by_chip_select[cs] = (struct tank_max31865_result){
		    .err = spi_is_ready_dt(&converters[cs].spi) ? 0 : -ENODEV};
	}
	each_converter(by_chip_select, prepare);
	k_msleep(SETTLE_MS);
	each_converter(by_chip_select, look_for_broken_wires);
	k_msleep(FIND_FAULTS_MS);
	each_converter(by_chip_select, start_measurement);
	k_msleep(MEASURE_MS);
	each_converter(by_chip_select, read_measurement);
	finish(by_chip_select);
}
