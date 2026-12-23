/*
 * Pack flash log items into one batch message: a CBOR array of records
 * (S-062, S-162; interfaces/records.cddl). Every uplink path uses this, so
 * the cloud gets the same bytes whichever one is in use.
 */

#ifndef TANK_RECORD_RECORD_BATCH_H_
#define TANK_RECORD_RECORD_BATCH_H_

#include <stddef.h>
#include <stdint.h>

#include "flash_log.h"
#include "record_cbor.h"

/* Records per message (tech lead, 26 Nov 2026). */
#define TANK_RECORD_BATCH_MAX 5U
/* A CBOR array header for up to 23 elements is one byte. */
#define TANK_RECORD_BATCH_CBOR_MAX (1U + TANK_RECORD_BATCH_MAX * TANK_RECORD_CBOR_MAX)

/*
 * Pack the leading items, up to TANK_RECORD_BATCH_MAX of count, into buf and
 * set *len. Stops at an item that cannot be encoded. Returns how many were
 * packed; 0 when the first cannot be, or for a bad argument.
 */
size_t tank_record_batch_pack(const char *dev_id, const struct tank_log_item *items, size_t count,
			      uint8_t *buf, size_t cap, size_t *len);

#endif /* TANK_RECORD_RECORD_BATCH_H_ */
