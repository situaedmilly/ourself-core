import Foundation
import CryptoKit
import Security
import CryptoTokenKit

let endpointID = "HW-OURSELFMAC-001"
let service = "online.ourself.sel f.endpoint-identity".replacingOccurrences(of: " ", with: "")
let account = endpointID
let provision = CommandLine.arguments.contains("--provision")

func keychainRead() throws -> Data? {
    let query: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: service,
        kSecAttrAccount as String: account,
        kSecReturnData as String: true,
        kSecMatchLimit as String: kSecMatchLimitOne
    ]
    var result: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &result)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let data = result as? Data else {
        throw NSError(domain: NSOSStatusErrorDomain, code: Int(status))
    }
    return data
}

func keychainWrite(_ data: Data) throws {
    let attributes: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: service,
        kSecAttrAccount as String: account,
        kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
        kSecValueData as String: data
    ]
    let status = SecItemAdd(attributes as CFDictionary, nil)
    guard status == errSecSuccess else {
        throw NSError(domain: NSOSStatusErrorDomain, code: Int(status))
    }
}

func output(_ object: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: object, options: [.prettyPrinted, .sortedKeys]),
          let text = String(data: data, encoding: .utf8) else {
        print("{\"status\":\"OUTPUT_SERIALIZATION_FAILED\"}")
        return
    }
    print(text)
}

do {
    guard SecureEnclave.isAvailable else {
        output(["status": "BLOCKED", "reason": "SECURE_ENCLAVE_UNAVAILABLE"])
        exit(2)
    }

    let existing = try keychainRead()
    let privateKey: SecureEnclave.P256.Signing.PrivateKey
    let created: Bool

    if let existing {
        privateKey = try SecureEnclave.P256.Signing.PrivateKey(dataRepresentation: existing)
        created = false
    } else {
        guard provision else {
            output(["status": "NOT_PROVISIONED", "endpoint_id": endpointID, "secure_enclave_available": true])
            exit(3)
        }
        privateKey = try SecureEnclave.P256.Signing.PrivateKey()
        try keychainWrite(privateKey.dataRepresentation)
        created = true
    }

    if let flagIndex = CommandLine.arguments.firstIndex(of: "--sign-file"),
       flagIndex + 1 < CommandLine.arguments.count {
        let artifactPath = CommandLine.arguments[flagIndex + 1]
        let artifact = try Data(contentsOf: URL(fileURLWithPath: artifactPath))
        let artifactDigest = Data(SHA256.hash(data: artifact))
        let artifactSignature = try privateKey.signature(for: artifactDigest)
        let artifactVerified = privateKey.publicKey.isValidSignature(artifactSignature, for: artifactDigest)
        let publicKey = privateKey.publicKey.rawRepresentation
        let fingerprint = SHA256.hash(data: publicKey).map { String(format: "%02x", $0) }.joined()
        output([
            "status": artifactVerified ? "LOCAL_ENDPOINT_ARTIFACT_SIGNATURE_VERIFIED" : "ARTIFACT_SIGNATURE_FAILED",
            "endpoint_id": endpointID,
            "artifact_path": artifactPath,
            "artifact_sha256": artifactDigest.map { String(format: "%02x", $0) }.joined(),
            "signature_algorithm": "P-256 ECDSA SHA-256",
            "signature_der_base64": artifactSignature.derRepresentation.base64EncodedString(),
            "public_key_raw_base64": publicKey.base64EncodedString(),
            "public_key_sha256": fingerprint,
            "verified_by_public_key": artifactVerified,
            "independent_attestation": false,
            "trust_root": false
        ])
        if !artifactVerified { exit(5) }
        exit(0)
    }

    let challenge = Data("OURSELF-SELFAUTHORITY-ENDPOINT-IDENTITY-CHALLENGE-v1".utf8) + Data((0..<32).map { _ in UInt8.random(in: 0...255) })
    let signature = try privateKey.signature(for: challenge)
    let verified = privateKey.publicKey.isValidSignature(signature, for: challenge)
    let publicKey = privateKey.publicKey.rawRepresentation
    let fingerprint = SHA256.hash(data: publicKey).map { String(format: "%02x", $0) }.joined()
    let os = ProcessInfo.processInfo.operatingSystemVersion

    output([
        "status": verified ? "HARDWARE_KEY_CREATED_AND_SELF_TESTED" : "SELF_TEST_FAILED",
        "endpoint_id": endpointID,
        "key_algorithm": "P-256 ECDSA",
        "key_provider": "CryptoKit SecureEnclave",
        "secure_enclave_available": SecureEnclave.isAvailable,
        "private_key_persisted": true,
        "private_key_exportable": false,
        "keychain_service": service,
        "keychain_account": account,
        "key_created_this_run": created,
        "public_key_raw_base64": publicKey.base64EncodedString(),
        "public_key_sha256": fingerprint,
        "challenge_base64": challenge.base64EncodedString(),
        "challenge_signature_der_base64": signature.derRepresentation.base64EncodedString(),
        "challenge_signature_verified": verified,
        "os_version": "\(os.majorVersion).\(os.minorVersion).\(os.patchVersion)",
        "attestation_status": "SELF_ASSERTED_NOT_INDEPENDENTLY_ATTESTED",
        "trust_root_status": "NOT_A_TRUST_ROOT",
        "independent_certifier_status": "NOT_ESTABLISHED"
    ])
    if !verified { exit(4) }
} catch {
    output(["status": "ERROR", "error": String(describing: error)])
    exit(1)
}
