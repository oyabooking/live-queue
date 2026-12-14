
"use strict";

window.OYA_CRYPTO = (() => {

    const encoder = new TextEncoder();
    const decoder = new TextDecoder("utf-8", {
        fatal: true
    });

    const VERSION = "AES-256-GCM-RSA-OAEP-1";
    const ITERATIONS = 600000;

    function subtle() {
        if (!window.isSecureContext || !crypto.subtle) {
            throw new Error("Connexion sécurisée HTTPS requise.");
        }
        return crypto.subtle;
    }

    function bytes(value) {
        return value instanceof Uint8Array
            ? value
            : new Uint8Array(value);
    }

    function toBase64(value) {
        const data = bytes(value);
        let result = "";

        for (let i = 0; i < data.length; i += 8192) {
            result += String.fromCharCode(
                ...data.subarray(i, i + 8192)
            );
        }

        return btoa(result);
    }

    function fromBase64(value) {
        return Uint8Array.from(
            atob(value),
            character => character.charCodeAt(0)
        );
    }

    function random(length) {
        return crypto.getRandomValues(
            new Uint8Array(length)
        );
    }

    function encodeJSON(value) {
        return encoder.encode(JSON.stringify(value));
    }

    function decodeJSON(value) {
        return JSON.parse(decoder.decode(value));
    }

    async function hash(value) {
        const data = typeof value === "string"
            ? encoder.encode(value)
            : bytes(value);

        const digest = await subtle().digest(
            "SHA-256",
            data
        );

        return Array.from(new Uint8Array(digest))
            .map(value => value.toString(16).padStart(2, "0"))
            .join("");
    }

    async function generateKeyPair() {
        return subtle().generateKey(
            {
                name: "RSA-OAEP",
                modulusLength: 3072,
                publicExponent: new Uint8Array([1, 0, 1]),
                hash: "SHA-256"
            },
            true,
            ["encrypt", "decrypt"]
        );
    }

    async function exportPublicKey(key) {
        const data = await subtle().exportKey(
            "spki",
            key
        );

        return toBase64(data);
    }

    async function importPublicKey(value) {
        const clean = value
            .replace(/-----BEGIN PUBLIC KEY-----/g, "")
            .replace(/-----END PUBLIC KEY-----/g, "")
            .replace(/\s/g, "");

        const key = await subtle().importKey(
            "spki",
            fromBase64(clean),
            {
                name: "RSA-OAEP",
                hash: "SHA-256"
            },
            true,
            ["encrypt"]
        );

        if (key.algorithm.modulusLength < 3072) {
            throw new Error("Clé publique insuffisante.");
        }

        return key;
    }

    async function publicKeyId(key) {
        const data = await subtle().exportKey(
            "spki",
            key
        );

        return hash(data);
    }

    async function derivePasswordKey(
        password,
        salt,
        iterations
    ) {
        if (typeof password !== "string" ||
            password.length < 12) {
            throw new Error(
                "Phrase secrète de 12 caractères minimum."
            );
        }

        const material = await subtle().importKey(
            "raw",
            encoder.encode(password),
            "PBKDF2",
            false,
            ["deriveKey"]
        );

        return subtle().deriveKey(
            {
                name: "PBKDF2",
                salt,
                iterations,
                hash: "SHA-256"
            },
            material,
            {
                name: "AES-GCM",
                length: 256
            },
            false,
            ["encrypt", "decrypt"]
        );
    }

    async function protectPrivateKey(
        keyPair,
        password
    ) {
        const salt = random(32);
        const iv = random(12);

        const passwordKey = await derivePasswordKey(
            password,
            salt,
            ITERATIONS
        );

        const privateData = new Uint8Array(
            await subtle().exportKey(
                "pkcs8",
                keyPair.privateKey
            )
        );

        const publicKey = await exportPublicKey(
            keyPair.publicKey
        );

        const keyId = await publicKeyId(
            keyPair.publicKey
        );

        try {
            const encrypted = await subtle().encrypt(
                {
                    name: "AES-GCM",
                    iv,
                    additionalData: encoder.encode(keyId),
                    tagLength: 128
                },
                passwordKey,
                privateData
            );

            return {
                version: 1,
                algorithm: "PBKDF2-SHA256-AES256-GCM",
                iterations: ITERATIONS,
                keyId,
                publicKey,
                salt: toBase64(salt),
                iv: toBase64(iv),
                encryptedPrivateKey: toBase64(encrypted)
            };

        } finally {
            privateData.fill(0);
        }
    }

    async function unlockPrivateKey(
        protectedKey,
        password
    ) {
        if (
            protectedKey?.version !== 1 ||
            protectedKey.algorithm !==
                "PBKDF2-SHA256-AES256-GCM" ||
            protectedKey.iterations !== ITERATIONS
        ) {
            throw new Error("Format de clé invalide.");
        }

        const publicKey = await importPublicKey(
            protectedKey.publicKey
        );

        const keyId = await publicKeyId(publicKey);

        if (keyId !== protectedKey.keyId) {
            throw new Error("Clé publique incohérente.");
        }

        const salt = fromBase64(protectedKey.salt);
        const iv = fromBase64(protectedKey.iv);

        if (salt.length !== 32 || iv.length !== 12) {
            throw new Error("Format de clé invalide.");
        }

        const passwordKey = await derivePasswordKey(
            password,
            salt,
            protectedKey.iterations
        );

        let privateData;

        try {
            privateData = new Uint8Array(
                await subtle().decrypt(
                    {
                        name: "AES-GCM",
                        iv,
                        additionalData: encoder.encode(keyId),
                        tagLength: 128
                    },
                    passwordKey,
                    fromBase64(
                        protectedKey.encryptedPrivateKey
                    )
                )
            );

            const privateKey = await subtle().importKey(
                "pkcs8",
                privateData,
                {
                    name: "RSA-OAEP",
                    hash: "SHA-256"
                },
                false,
                ["decrypt"]
            );

            // Vérification de la correspondance
            // entre la clé publique et la clé privée.

            const challenge = random(32);

            const encryptedChallenge =
                await subtle().encrypt(
                    { name: "RSA-OAEP" },
                    publicKey,
                    challenge
                );

            const decryptedChallenge =
                await subtle().decrypt(
                    { name: "RSA-OAEP" },
                    privateKey,
                    encryptedChallenge
                );

            if (
                await hash(challenge) !==
                await hash(decryptedChallenge)
            ) {
                throw new Error("Clés incompatibles.");
            }

            return {
                privateKey,
                publicKey,
                keyId
            };

        } catch {
            throw new Error(
                "Phrase secrète incorrecte ou clé endommagée."
            );

        } finally {
            if (privateData) {
                privateData.fill(0);
            }
        }
    }

    async function encrypt(
        content,
        recipients,
        context
    ) {
        if (!Array.isArray(recipients) ||
            recipients.length === 0) {
            throw new Error("Destinataire manquant.");
        }

        if (typeof context !== "string" ||
            !context.length) {
            throw new Error("Contexte du document manquant.");
        }

        const data = encodeJSON(content);

        const aesKey = await subtle().generateKey(
            {
                name: "AES-GCM",
                length: 256
            },
            true,
            ["encrypt", "decrypt"]
        );

        const iv = random(12);

        const wrappedKeys = Object.create(null);

        for (const recipient of recipients) {

            const key = recipient.publicKey;
            const keyId = await publicKeyId(key);

            if (wrappedKeys[keyId]) {
                continue;
            }

            const wrapped = await subtle().wrapKey(
                "raw",
                aesKey,
                key,
                { name: "RSA-OAEP" }
            );

            wrappedKeys[keyId] = toBase64(wrapped);
        }

        const additionalData = encoder.encode(
            VERSION + "|" + context
        );

        try {
            const documentHash = await hash(data);

            const encrypted = await subtle().encrypt(
                {
                    name: "AES-GCM",
                    iv,
                    additionalData,
                    tagLength: 128
                },
                aesKey,
                data
            );

            const envelope = {
                version: VERSION,
                context,
                iv: toBase64(iv),
                wrappedKeys,
                ciphertext: toBase64(encrypted)
            };

            return {
                payload: toBase64(
                    encodeJSON(envelope)
                ),
                documentHash
            };

        } finally {
            data.fill(0);
        }
    }

    async function decrypt(
        payload,
        privateKey,
        keyId,
        expectedContext,
        expectedHash = null
    ) {
        const envelope = decodeJSON(
            fromBase64(payload)
        );

        if (
            envelope.version !== VERSION ||
            envelope.context !== expectedContext
        ) {
            throw new Error(
                "Document ou contexte incompatible."
            );
        }

        const wrappedKey =
            envelope.wrappedKeys?.[keyId];

        if (!wrappedKey) {
            throw new Error(
                "Cette clé ne permet pas de lire le document."
            );
        }

        const iv = fromBase64(envelope.iv);

        if (iv.length !== 12) {
            throw new Error("Document invalide.");
        }

        const aesKey = await subtle().unwrapKey(
            "raw",
            fromBase64(wrappedKey),
            privateKey,
            { name: "RSA-OAEP" },
            {
                name: "AES-GCM",
                length: 256
            },
            false,
            ["decrypt"]
        );

        const plaintext = new Uint8Array(
            await subtle().decrypt(
                {
                    name: "AES-GCM",
                    iv,
                    additionalData: encoder.encode(
                        VERSION + "|" + expectedContext
                    ),
                    tagLength: 128
                },
                aesKey,
                fromBase64(envelope.ciphertext)
            )
        );

        try {
            const documentHash = await hash(plaintext);

            if (
                expectedHash !== null &&
                documentHash !== expectedHash
            ) {
                throw new Error(
                    "Empreinte du document incorrecte."
                );
            }

            return {
                content: decodeJSON(plaintext),
                documentHash
            };

        } finally {
            plaintext.fill(0);
        }
    }

    return Object.freeze({
        VERSION,
        hash,
        toBase64,
        fromBase64,
        generateKeyPair,
        exportPublicKey,
        importPublicKey,
        publicKeyId,
        protectPrivateKey,
        unlockPrivateKey,
        encrypt,
        decrypt
    });

})();
