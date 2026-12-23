/*
 * The real tank_net_ops (S-159): Zephyr's default network interface, DHCPv4
 * and SNTP. A thin wrapper, built only when CONFIG_NETWORKING is set, so it is
 * checked on the bench and not by a native_sim test (as sntp_client.h).
 */

#ifndef TANK_COMMUNICATIONS_NET_ZEPHYR_H_
#define TANK_COMMUNICATIONS_NET_ZEPHYR_H_

#include "net_service.h"

/* The ops; ctx is unused. */
const struct tank_net_ops *tank_net_zephyr_ops(void);

#endif /* TANK_COMMUNICATIONS_NET_ZEPHYR_H_ */
