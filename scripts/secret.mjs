// Génère un secret local pour APP_SECRET. N'écrit rien sur le disque.
import { randomBytes } from 'node:crypto';

console.log(randomBytes(48).toString('base64url'));
