/*
 * The device's own private key (S-163, ADR-0005 decision 1).
 *
 * An ECDSA P-256 key made on the board and held by PSA in internal flash. It
 * can only sign: PSA refuses to export it, so no code here or elsewhere can
 * read it out. What leaves the device is a certificate request (CSR), which
 * holds the public key and the device id, for our CA to sign.
 *
 * On the FRDM it is encrypted in flash with a key that only this chip can make
 * (S-174, src/hardware/chip_storage_key.h). If that key ever differs, the
 * device key cannot be opened: an error here, never a new identity.
 */

#ifndef TANK_COMMUNICATIONS_DEVICE_KEY_H_
#define TANK_COMMUNICATIONS_DEVICE_KEY_H_

#include <stdbool.h>
#include <stddef.h>

#include <psa/crypto.h>
#include <zephyr/psa/key_ids.h>

#define TANK_DEVICE_KEY_ID ZEPHYR_PSA_APPLICATION_KEY_ID_RANGE_BEGIN
/* Storage entry that says this device has made its key once. */
#define TANK_DEVICE_KEY_MADE_UID (ZEPHYR_PSA_APPLICATION_KEY_ID_RANGE_BEGIN + 1U)

/* Room for the PEM of a CSR with the longest device id, and its NUL. */
#define TANK_DEVICE_KEY_CSR_MAX 640U

/*
 * Make the key if this device never had one, otherwise check the stored one.
 * *made says which. A new key is a new identity, so a key that was made and
 * is now missing is an error, not a reason to make another.
 *
 * Returns 0; -EINVAL if made is NULL; -ENOENT if the key was made and is
 * gone; -EBADMSG if the stored key is not of the kind made here; -EIO for a
 * storage or crypto failure.
 */
int tank_device_key_prepare(bool *made);

/*
 * Write a CSR signed with the device key into pem, as NUL-terminated PEM with
 * dev_id as the common name. Returns 0; -EINVAL for a NULL argument or a
 * dev_id that is empty, longer than TANK_RECORD_DEV_ID_MAX or not only
 * letters, digits, '-' and '_'; -EIO if the key cannot sign or cap is small.
 */
int tank_device_key_csr(const char *dev_id, char *pem, size_t cap);

#endif /* TANK_COMMUNICATIONS_DEVICE_KEY_H_ */
