#ifndef TANK_MEASUREMENT_HEALTH_H_
#define TANK_MEASUREMENT_HEALTH_H_

#include <stdint.h>
#include <stdbool.h>

int health_init(void);

void health_tick(void);

bool health_led_status(void);

uint32_t health_heartbeat(void);

#ifdef CONFIG_BOARD_NATIVE_SIM
void health_set_led_stub(bool status);
#endif

#endif
