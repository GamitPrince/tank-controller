/*
 * Read the 4-20 mA loops through the AD4111, over SPI (S-175).
 *
 * The devicetree says which of the chip's current inputs each channel of the
 * signal list is wired to. One round converts one channel after the other, each
 * for 40 ms with the chip's filter against 50 and 60 Hz hum, and takes about
 * 85 ms.
 *
 * The chip uses its own 2.5 V reference and the calibration it got in the
 * factory for its current inputs. Every transfer carries a checksum. The
 * settings are read back in every round, and a chip that lost them (or its
 * power) gives no value in that round and is set up again in the next.
 *
 * Only the channel to be read is switched on, and its conversion is started
 * anew. So a round that is held up reads a later value of the same loop, never
 * one of the other loop or of an earlier round.
 *
 * It only measures: the chip's two general-purpose outputs stay off. Whether a
 * current is healthy is decided in loop_level.h.
 */

#ifndef TANK_HARDWARE_AD4111_SPI_H_
#define TANK_HARDWARE_AD4111_SPI_H_

#include "ad4111.h"

/* One result per channel number; entry 0 is not a channel. */
#define TANK_AD4111_RESULTS (TANK_AD4111_CHANNEL_MAX + 1U)

struct tank_ad4111_result {
	/*
	 * 0 for a new measurement. Otherwise -ENODEV: not in the devicetree, or
	 * the bus is not ready; -EBADMSG: no answer, or a garbled one; -EIO: not
	 * an AD4111, or it lost its settings; -ETIMEDOUT: no conversion ended; or
	 * the error of the transfer.
	 */
	int err;
	/* With an error it is not ready and carries no current. */
	struct tank_ad4111_reading reading;
};

/*
 * Measure every loop once. by_channel has TANK_AD4111_RESULTS entries, and all
 * of them are written. An error of the chip counts for all loops, since they
 * share it. Sleeps while the chip works; one caller at a time.
 */
void tank_ad4111_spi_round(struct tank_ad4111_result *by_channel);

#endif /* TANK_HARDWARE_AD4111_SPI_H_ */
