/*
 * Read the optocoupler inputs from the board's pins (S-170).
 *
 * The devicetree says which pin carries which channel (S-154), and the signal
 * list says what a channel means. This module reads the pin of a contact's own
 * channel and hands the level to the contact code (level_switch.h), which does
 * the debounce. It decides nothing itself.
 *
 * SAFETY (AGENTS.md section 1, ADR-0003 decision 8): channels 1, 2 and 10 to
 * 15 belong to the plant's hardwired safety chain and alarm devices, which
 * Phase 1 only ever reads. Every pin is set up as an input. There is no way to
 * drive, reset or bypass one here, and nothing in this module may gain one.
 * The equipment contacts, channels 3 to 9, use the same reader.
 *
 * A pin that cannot be set up or read gives its contact no sample. The contact
 * then has no state or goes stale (level_switch.h). It never reads as healthy.
 */

#ifndef TANK_SAFETY_DIGITAL_INPUTS_H_
#define TANK_SAFETY_DIGITAL_INPUTS_H_

#include <stdint.h>

#include "level_switch.h"

/*
 * Set up the pin of every channel in the devicetree as an input. A pin that
 * fails does not stop the others. Returns 0, or the first error.
 */
int tank_digital_inputs_init(void);

/*
 * Read the pin of sw's channel once and give sw that sample, taken at now_ms.
 *
 * Returns 0; -EINVAL if sw is NULL; -ENODEV if its channel has no pin or the
 * pin was not set up; or the error of the read. On an error sw gets no sample.
 */
int tank_digital_inputs_sample(struct tank_level_switch *sw, uint32_t now_ms);

#endif /* TANK_SAFETY_DIGITAL_INPUTS_H_ */
