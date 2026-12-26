/*
 * Six simulated MAX31865 converters on a simulated SPI bus (S-172).
 *
 * Each keeps the chip's registers, works as long as the chip does, and keeps
 * its last value until a new measurement ends. The bus refuses what the FRDM's
 * SPI unit refuses.
 */

#ifndef FAKE_CONVERTERS_H_
#define FAKE_CONVERTERS_H_

#include <stdint.h>

#include <zephyr/device.h>

#define FAKE_RREF_OHMS 430.0f

enum fake_state {
	FAKE_OK = 0,
	/* A broken or loose wire, in three ways that the bench showed (S-172). */
	FAKE_WIRE_READS_HIGHEST, /* and every check notices it */
	FAKE_WIRE_READS_ZERO,	 /* and only the low limit notices it */
	FAKE_WIRE_READS_NORMAL,	 /* and only the look for broken wires notices it */
	FAKE_MISSING_LOW,	 /* no converter, the bus reads zeros */
	FAKE_MISSING_HIGH,	 /* no converter, the bus reads ones */
	FAKE_DOES_NOT_START,	 /* a measurement never starts */
	FAKE_DOES_NOT_END,	 /* a measurement never ends */
	FAKE_GARBLES_RESULTS,	 /* one bit is wrong when all registers are read */
	FAKE_TRANSFER_FAILS,
};

/* All six as after power-on, with a healthy sensor of 100 ohm. */
void fake_converters_reset(void);

/* cs is the chip select number, 1 to 6. */
void fake_converter_set(uint32_t cs, enum fake_state state);
void fake_converter_set_ohms(uint32_t cs, float ohms);

/* Take the power away for a moment, delay_ms from now. */
void fake_converter_lose_power_in(uint32_t cs, uint32_t delay_ms);

/* The configuration register, and how long the sensor current was on in total. */
uint8_t fake_converter_config(uint32_t cs);
uint32_t fake_converter_current_on_ms(uint32_t cs);

const struct device *fake_converters_bus(void);

#endif /* FAKE_CONVERTERS_H_ */
