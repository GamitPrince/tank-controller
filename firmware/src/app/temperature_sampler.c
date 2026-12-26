/*
 * Measure the product temperatures once per period (S-172).
 * See temperature_sampler.h for the behaviour.
 */

#include "temperature_sampler.h"

#include <errno.h>

#include <zephyr/logging/log.h>
#include <zephyr/sys/util.h>

LOG_MODULE_REGISTER(tank_temperatures);

#define SAMPLER_STACK_SIZE 2048
/* Below the scan service's 5, and above the uplink and the network. */
#define SAMPLER_PRIORITY K_PRIO_PREEMPT(6)

K_THREAD_STACK_DEFINE(temperature_sampler_stack, SAMPLER_STACK_SIZE);

static atomic_t sampler_running = ATOMIC_INIT(0);

/* The error, the flags and the code say why; firmware/bench/README.md explains them. */
static void log_change(const struct tank_product_temperature *sensor,
		       const struct tank_max31865_result *result,
		       const struct tank_product_temperature_status *status)
{
	const unsigned int signal_id = status->signal_id;
	const unsigned int cs = sensor->config.chip_select;

	if (status->quality == TANK_QUALITY_FAULT) {
		LOG_WRN("temperature %u (CS%u) is a fault: error %d, flags 0x%02x, code %u",
			signal_id, cs, result->err, result->reading.fault_flags,
			result->reading.raw_code15);
	} else {
		LOG_INF("temperature %u (CS%u) reads %d degC", signal_id, cs,
			(int)status->temperature_degc);
	}
}

static void take_result(struct tank_temperature_sampler *s, struct tank_product_temperature *sensor,
			const struct tank_max31865_result *result, uint32_t started_ms)
{
	struct tank_product_temperature_status before;
	struct tank_product_temperature_status after;

	(void)tank_product_temperature_status(sensor, started_ms, &before);
	(void)tank_product_temperature_update(sensor, &result->reading, started_ms);
	(void)tank_product_temperature_status(sensor, started_ms, &after);
	if (after.quality == TANK_QUALITY_FAULT) {
		s->stats.faults++;
	}
	if ((before.quality == TANK_QUALITY_UNCONFIGURED) ||
	    ((before.quality == TANK_QUALITY_FAULT) != (after.quality == TANK_QUALITY_FAULT))) {
		log_change(sensor, result, &after);
	}
}

/* due says how often the period ended since the last round. */
static void measure_round(struct tank_temperature_sampler *s, uint32_t due)
{
	struct tank_max31865_result by_chip_select[TANK_MAX31865_RESULTS];
	/* A reading counts as old as its round, so its age is never understated. */
	const uint32_t started_ms = k_uptime_get_32();

	s->cfg.measure(by_chip_select);
	(void)k_mutex_lock(s->cfg.lock, K_FOREVER);
	for (size_t i = 0U; i < s->cfg.count; i++) {
		struct tank_product_temperature *sensor = &s->cfg.sensors[i];

		take_result(s, sensor, &by_chip_select[sensor->config.chip_select], started_ms);
	}
	(void)k_mutex_unlock(s->cfg.lock);
	s->stats.longest_round_ms = MAX(s->stats.longest_round_ms, k_uptime_get_32() - started_ms);
	s->stats.late += due - 1U;
	s->stats.rounds++;
}

static void sampler_main(void *p1, void *p2, void *p3)
{
	struct tank_temperature_sampler *s = p1;

	ARG_UNUSED(p2);
	ARG_UNUSED(p3);
	/* Started here: the scan service's first scan came just before. */
	k_timer_start(&s->timer, K_MSEC(s->cfg.period_ms / 2U), K_MSEC(s->cfg.period_ms));
	while (!atomic_get(&s->stopping)) {
		const uint32_t due = k_timer_status_sync(&s->timer);

		/* 0 when the timer was stopped. */
		if (due > 0U) {
			measure_round(s, due);
		}
	}
	k_timer_stop(&s->timer);
}

int tank_temperature_sampler_start(struct tank_temperature_sampler *s,
				   const struct tank_temperature_sampler_config *cfg)
{
	if ((s == NULL) || (cfg == NULL) || (cfg->sensors == NULL) || (cfg->count == 0U) ||
	    (cfg->lock == NULL) || (cfg->measure == NULL) || (cfg->period_ms == 0U)) {
		return -EINVAL;
	}
	if (!atomic_cas(&sampler_running, 0, 1)) {
		return -EALREADY;
	}
	*s = (struct tank_temperature_sampler){.cfg = *cfg};
	k_timer_init(&s->timer, NULL, NULL);
	s->tid = k_thread_create(&s->thread, temperature_sampler_stack,
				 K_THREAD_STACK_SIZEOF(temperature_sampler_stack), sampler_main, s,
				 NULL, NULL, SAMPLER_PRIORITY, 0, K_NO_WAIT);
	return 0;
}

int tank_temperature_sampler_stop(struct tank_temperature_sampler *s)
{
	if ((s == NULL) || (s->tid == NULL)) {
		return -EINVAL;
	}
	atomic_set(&s->stopping, 1);
	/* Also wakes the thread. */
	k_timer_stop(&s->timer);
	(void)k_thread_join(&s->thread, K_FOREVER);
	s->tid = NULL;
	atomic_set(&sampler_running, 0);
	return 0;
}

const struct tank_temperature_sampler_stats *
tank_temperature_sampler_stats(const struct tank_temperature_sampler *s)
{
	return (s == NULL) ? NULL : &s->stats;
}
