/* See net_zephyr.h. */

#include "net_zephyr.h"

#include <errno.h>
#include <stddef.h>
#include <time.h>

/* net_if.h first: dhcpv4.h does not declare struct net_if itself. */
#include <zephyr/net/net_if.h>

#include <zephyr/net/dhcpv4.h>
#include <zephyr/sys/clock.h>

#include "sntp_client.h"

static int start(void *ctx)
{
	struct net_if *iface = net_if_get_default();

	ARG_UNUSED(ctx);
	if (iface == NULL) {
		return -ENODEV;
	}
	net_dhcpv4_start(iface);
	return 0;
}

static bool link_up(void *ctx)
{
	ARG_UNUSED(ctx);
	return net_if_is_carrier_ok(net_if_get_default());
}

static bool has_address(void *ctx)
{
	ARG_UNUSED(ctx);
	return net_if_ipv4_get_global_addr(net_if_get_default(), NET_ADDR_PREFERRED) != NULL;
}

static int sync(void *ctx, uint64_t *epoch_ms_out)
{
	const int err =
	    tank_sntp_sync(CONFIG_TANK_SNTP_SERVER, CONFIG_TANK_SNTP_TIMEOUT_MS, epoch_ms_out);

	ARG_UNUSED(ctx);
	if (err == 0) {
		/* TLS checks certificate dates against the system clock (S-164). */
		const struct timespec now = {.tv_sec = (time_t)(*epoch_ms_out / MSEC_PER_SEC),
					     .tv_nsec = (long)(*epoch_ms_out % MSEC_PER_SEC) *
							NSEC_PER_MSEC};

		(void)sys_clock_settime(SYS_CLOCK_REALTIME, &now);
	}
	return err;
}

static uint32_t now_ms(void *ctx)
{
	ARG_UNUSED(ctx);
	return k_uptime_get_32();
}

const struct tank_net_ops *tank_net_zephyr_ops(void)
{
	static const struct tank_net_ops ops = {.start = start,
						.link_up = link_up,
						.has_address = has_address,
						.sync = sync,
						.now_ms = now_ms};

	return &ops;
}
