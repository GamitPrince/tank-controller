/*
 * Measure with all MAX31865 converters at once, over SPI (S-172).
 *
 * The devicetree says which chip select each converter has, its reference
 * resistor, its filter and its limits (S-154). One round switches the sensor
 * currents on, lets every converter look for broken wires, measures, reads the
 * results and switches the currents off. It takes about 85 ms, and the current
 * is off for the rest of the second, so it hardly warms the sensor.
 *
 * A converter gives its last value again when no new measurement took place.
 * So a result counts only when the measurement was seen to start and to end,
 * and the converter still has the settings of this round. They are written in
 * every round, so a converter that lost its power needs no other care.
 *
 * Zephyr's own driver for this chip is not used: it cannot reach chip selects
 * 5 and 6 on the FRDM, does not look for broken wires, and gives an old value
 * as a new one.
 *
 * It talks to the temperature converters only and drives no other output.
 */

#ifndef TANK_HARDWARE_MAX31865_SPI_H_
#define TANK_HARDWARE_MAX31865_SPI_H_

#include "max31865.h"

/* One result per chip select number; entry 0 is not a converter. */
#define TANK_MAX31865_RESULTS (TANK_MAX31865_CHIP_SELECT_MAX + 1U)

struct tank_max31865_result {
	/*
	 * 0 when the converter made a new measurement. Otherwise -ENODEV: not in
	 * the devicetree, or its bus is not ready; -EIO: no answer, or it lost
	 * its settings; -ETIMEDOUT: the measurement did not end; or the error of
	 * the transfer.
	 */
	int err;
	/* With an error it carries the fault bit and no measurement. */
	struct tank_max31865_reading reading;
};

/*
 * Measure once with every converter. by_chip_select has TANK_MAX31865_RESULTS
 * entries, and all of them are written. A converter that fails does not stop
 * the others. Sleeps while the converters work; one caller at a time.
 */
void tank_max31865_spi_round(struct tank_max31865_result *by_chip_select);

#endif /* TANK_HARDWARE_MAX31865_SPI_H_ */
