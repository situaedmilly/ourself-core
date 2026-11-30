import Foundation
import CryptoKit

func emit(_ value: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: value, options: [.prettyPrinted, .sortedKeys]),
          let text = String(data: data, encoding: .utf8) else {
        print("{\"status\":\"OUTPUT_SERIALIZATION_FAILED\"}")
        return
    }
    print(text)
}

func argument(_ flag: String) -> String? {
    guard let index = CommandLine.arguments.firstIndex(of: flag),
          index + 1 < CommandLine.arguments.count else { return nil }
    return CommandLine.arguments[index + 1]
}

do {
    guard let filePath = argument("--file"),
          let publicKeyBase64 = argument("--public-key-base64"),
          let signatureBase64 = argument("--signature-base64"),
          let publicKeyData = Data(base64Encoded: publicKeyBase64),
          let signatureData = Data(base64Encoded: signatureBase64) else {
        emit(["status": "INVALID_ARGUMENTS", "required": ["--file", "--public-key-base64", "--signature-base64"]])
        exit(2)
    }

    let artifact = try Data(contentsOf: URL(fileURLWithPath: filePath))
    let publicKey = try P256.Signing.PublicKey(rawRepresentation: publicKeyData)
    let signature = try P256.Signing.ECDSASignature(derRepresentation: signatureData)
    let digest = Data(SHA256.hash(data: artifact))
    let verified = publicKey.isValidSignature(signature, for: digest)
    let digestHex = digest.map { String(format: "%02x", $0) }.joined()
    let fingerprint = SHA256.hash(data: publicKeyData).map { String(format: "%02x", $0) }.joined()

    emit([
        "status": verified ? "ARTIFACT_SIGNATURE_VALID" : "ARTIFACT_SIGNATURE_INVALID",
        "artifact_path": filePath,
        "artifact_sha256": digestHex,
        "public_key_sha256": fingerprint,
        "signature_algorithm": "P-256 ECDSA SHA-256",
        "verified": verified,
        "verification_mode": "PUBLIC_KEY_ONLY_NO_PRIVATE_KEY_ACCESS"
    ])
    if !verified { exit(3) }
} catch {
    emit(["status": "ERROR", "error": String(describing: error)])
    exit(1)
}
