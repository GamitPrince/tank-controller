/*
 * A simulated AD4111 (S-175), written from the datasheet and not from the
 * driver: its registers, checksums, reset, reference and conversion times.
 */

#ifndef FAKE_AD4111_H_
#define FAKE_AD4111_H_

#include <stddef.h>
#include <stdint.h>

#include <zephyr/device.h>

#define FAKE_INPUTS 4U

enum fake_state {
	FAKE_OK,
	/* No chip: the data line stays low, or high. */
	FAKE_MISSING_LOW,
	FAKE_MISSING_HIGH,
	/* Another chip of the family, with its own ID. */
	FAKE_OTHER_CHIP,
	FAKE_TRANSFER_FAILS,
	/* One bit is wrong in every conversion result on its way out. */
	FAKE_GARBLES_RESULTS,
	/* One bit is wrong in every write of the filter on its way in. */
	FAKE_GARBLES_THE_START,
	/* A write of the filter has no effect, and the chip does not say so. */
	FAKE_LOSES_THE_START,
	FAKE_NEVER_CONVERTS,
};

/* A chip that has just got its power, its clock exact and 12 mA everywhere. */
void fake_ad4111_reset(void);
void fake_ad4111_set(enum fake_state state);
void fake_ad4111_set_ma(size_t input, float ma);
/* In thousandths: 25 is a clock 2.5 % too slow. */
void fake_ad4111_set_clock_error(int32_t slower_permille);
/* After this time the chip loses its power for a moment. */
void fake_ad4111_lose_power_in(uint32_t delay_ms);
/* After this time these bits of a register change by themselves. */
void fake_ad4111_flip_in(uint32_t delay_ms, uint8_t reg, uint32_t bits);
uint32_t fake_ad4111_reg(uint8_t reg);
uint32_t fake_ad4111_resets(void);
uint8_t fake_ad4111_checksum(const uint8_t *bytes, size_t count);
const struct device *fake_ad4111_bus(void);

#endif /* FAKE_AD4111_H_ */
