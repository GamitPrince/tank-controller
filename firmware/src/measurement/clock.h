#ifndef TANK_MEASUREMENT_CLOCK_H_
#define TANK_MEASUREMENT_CLOCK_H_

#include <stdint.h>
#include <stdbool.h>

struct clock_now {
	uint64_t boot_relative_ms;
	uint32_t boot_id;
	bool time_known;
};

int clock_init(void);

struct clock_now clock_now(void);

uint32_t clock_get_boot_id(void);

bool clock_is_time_known(void);

#endif
