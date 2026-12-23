/* See record_batch.h. */

#include "record_batch.h"

/* CBOR major type 4 (array) with the count in the initial byte. */
#define CBOR_ARRAY_HEAD 0x80U

size_t tank_record_batch_pack(const char *dev_id, const struct tank_log_item *items, size_t count,
			      uint8_t *buf, size_t cap, size_t *len)
{
	const size_t max = (count < TANK_RECORD_BATCH_MAX) ? count : TANK_RECORD_BATCH_MAX;
	size_t used = 1U;
	size_t n = 0U;

	if (dev_id == NULL || items == NULL || buf == NULL || cap == 0U || len == NULL) {
		return 0U;
	}
	while (n < max) {
		size_t rec =
		    tank_record_cbor_encode_item(dev_id, &items[n], &buf[used], cap - used);

		if (rec == 0U) {
			break;
		}
		used += rec;
		n++;
	}
	buf[0] = (uint8_t)(CBOR_ARRAY_HEAD | n);
	*len = used;
	return n;
}
