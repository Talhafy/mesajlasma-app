import { api } from '../api/httpClient';
import { base64ToBytes, pinAccountRoot } from './vault';

type DirectoryDevice = {
  id: string; userId: string; signaturePublicKey: string; approvedByDeviceId: string | null;
  approvalSignature: string | null; approvedByVault?: boolean; revokedAt: string | null;
};
type DeviceDirectory = {
  userIds: string[]; devices: DirectoryDevice[]; isGroup?: boolean; adminId?: string | null;
  vaultAuthorities?: { userId: string; issuerId: string; historyPublicKey: string; publicKey: string; signature: string }[];
};

export const signedFields = (fields: string[]) => new TextEncoder().encode(JSON.stringify(fields));
export const approvalBytes = (userId: string, approverId: string, deviceId: string, publicKey: string) =>
  signedFields(['mls-device-approval-v1', userId, approverId, deviceId, publicKey]);

export const verifySignature = async (signer: string, signature: string, bytes: Uint8Array) => {
  try {
    const key = await crypto.subtle.importKey('raw', base64ToBytes(signer) as BufferSource, 'Ed25519', false, ['verify']);
    return await crypto.subtle.verify('Ed25519', key, base64ToBytes(signature) as BufferSource, bytes as BufferSource);
  } catch { return false; }
};

export const loadTrustedDirectory = async (localUserId: string, conversationId: string, messageId?: string) => {
  const { data } = await api.get<DeviceDirectory>('/mls/conversations/' + conversationId + '/devices', { params: { messageId } });
  const active = new Map<string, DirectoryDevice>();
  const historyKeys = new Map<string, string>();
  if (new Set(data.devices.map(({ id }) => id)).size !== data.devices.length) throw new Error('Cihaz listesi geçersiz.');
  for (const userId of data.userIds) {
    const devices = data.devices.filter((device) => device.userId === userId);
    const roots = devices.filter((device) => !device.approvedByDeviceId && !device.approvalSignature && !device.approvedByVault);
    if (roots.length !== 1) continue;
    const [root] = roots;
    if (!await pinAccountRoot(localUserId, userId, root.id, root.signaturePublicKey)) {
      throw new Error('Hesabın güvenlik anahtarı değişti.');
    }
    const verified = new Map([[root.id, root]]);
    const vault = data.vaultAuthorities?.find((entry) => entry.userId === userId);
    let changed = true;
    while (changed) {
      changed = false;
      const issuer = vault && verified.get(vault.issuerId);
      if (vault && issuer && !historyKeys.has(userId) && await verifySignature(issuer.signaturePublicKey, vault.signature,
        signedFields(['account-vault-authority-v1', userId, issuer.id, vault.historyPublicKey, vault.publicKey]))) {
        historyKeys.set(userId, vault.historyPublicKey);
      }
      for (const device of devices) {
        if (verified.has(device.id) || !device.approvalSignature || !device.approvedByDeviceId) continue;
        const signer = verified.get(device.approvedByDeviceId);
        if (!signer) continue;
        const approved = device.approvedByVault
          ? vault && historyKeys.has(userId) && vault.issuerId === signer.id &&
            await verifySignature(vault.publicKey, device.approvalSignature,
              signedFields(['account-vault-device-v1', userId, device.id, device.signaturePublicKey]))
          : await verifySignature(signer.signaturePublicKey, device.approvalSignature,
            approvalBytes(userId, signer.id, device.id, device.signaturePublicKey));
        if (approved) {
          verified.set(device.id, device);
          changed = true;
        }
      }
    }
    for (const device of verified.values()) if (!device.revokedAt) active.set(device.id, device);
  }
  return { active, historyKeys, userIds: data.userIds, isGroup: data.isGroup, adminId: data.adminId };
};
