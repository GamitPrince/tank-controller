/*
 * The certificates of the device's outbound connection (S-166).
 *
 * The bench flashes them once into their own partition as one image, written
 * by firmware/scripts/provision_device.py:
 *
 *   offset 0   marker "TKCT"
 *   offset 4   format version (1)
 *   offset 8   length of the device certificate
 *   offset 12  length of the broker's CA certificate
 *   offset 16  CRC-32 (IEEE) of the whole image, with this field as zero
 *   offset 20  the device certificate, then the CA certificate, both DER
 *
 * Numbers are 32-bit little endian. The CRC finds damage; it is not a
 * security check. Certificate dates are not checked here, because the clock
 * may not be set yet at boot.
 */

#ifndef TANK_COMMUNICATIONS_DEVICE_CERTS_H_
#define TANK_COMMUNICATIONS_DEVICE_CERTS_H_

#include <stddef.h>
#include <stdint.h>
#include <sys/types.h>

#include <zephyr/device.h>

#define TANK_DEVICE_CERTS_HEADER_LEN 20U
/* Longest image, and most bytes both certificates may take together. */
#define TANK_DEVICE_CERTS_IMAGE_MAX 4096U
#define TANK_DEVICE_CERTS_MAX (TANK_DEVICE_CERTS_IMAGE_MAX - TANK_DEVICE_CERTS_HEADER_LEN)

/* device and ca point into image, so keep this where it is while in use. */
struct tank_device_certs {
	const uint8_t *device;
	size_t device_len;
	const uint8_t *ca;
	size_t ca_len;
	uint8_t image[TANK_DEVICE_CERTS_IMAGE_MAX];
};

/*
 * Read the certificates from size bytes of flash at offset, and check that
 * they are for dev_id and for the key held by device_key.c, which must have
 * been prepared. On an error, device and ca are NULL.
 *
 * Returns 0; -EINVAL for a NULL argument; -EIO if flash or the device key
 * cannot be read; -ENOENT if nothing is loaded; -EBADMSG if the image is
 * damaged or of another format; -EILSEQ if a certificate cannot be parsed;
 * -ENXIO if the common name is not dev_id; -EACCES if the certificate is for
 * another key.
 */
int tank_device_certs_load(const struct device *flash, off_t offset, size_t size,
			   const char *dev_id, struct tank_device_certs *certs);

/* What a result of tank_device_certs_load means, for the log. */
const char *tank_device_certs_reason(int err);

#endif /* TANK_COMMUNICATIONS_DEVICE_CERTS_H_ */
