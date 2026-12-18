import { MAX_PHOTO_FILE_BYTES } from "@/lib/intake/config";
import { checkUpload } from "@/lib/intake/files";

export const IDENTITY_ACCEPT = "image/jpeg,image/png";
const maxMB = MAX_PHOTO_FILE_BYTES / 1_048_576;

// Fail before transmitting sensitive files. The route validates the full upload independently.
export async function identityProblem(file: Blob, es: boolean): Promise<string | null> {
  if (file.size > MAX_PHOTO_FILE_BYTES) {
    return es ? `Elige una foto de hasta ${maxMB} MB.` : `Choose a photo up to ${maxMB} MB.`;
  }
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (checkUpload("identity", header).ok) return null;
  return es
    ? "Elige una foto JPG o PNG. Si tienes un PDF o HEIC, exporta la página completa como imagen."
    : "Choose a JPG or PNG photo. For PDF or HEIC, export the full page as an image.";
}

export function IdentityNotice({ es, live }: { es: boolean; live: boolean }) {
  return (
    <div className="mt-3 space-y-2 rounded-xl bg-blue-50 p-3 text-sm leading-relaxed text-blue-950" data-testid="identity-privacy">
      <p className="font-semibold">{es ? `Foto completa JPG o PNG, hasta ${maxMB} MB.` : `Full JPG or PNG image, up to ${maxMB} MB.`}</p>
      <p>
        {!live
          ? es ? "Demo. Usa solo imágenes de ejemplo, sin datos reales." : "Demo. Use sample images only, without real personal details."
          : es
            ? "Guardamos la imagen original en privado, incluidos los números visibles. Nuestro equipo puede revisarla y Anthropic puede recibir la imagen para verificarla con IA. Cuando se necesita, nuestro proveedor de impresión la incluye en la carta al buró."
            : "We store the original image privately, including visible numbers. Our team can review it and Anthropic may receive the image for an AI check. When needed, our print provider includes a copy in the letter to the bureau."}
      </p>
      <p>
        {es ? "Usa este portal. Nunca envíes documentos por WhatsApp." : "Use this portal. Never send documents over WhatsApp."}{" "}
        <a href="/privacidad" target="_blank" rel="noopener noreferrer" className="font-medium underline">
          {es ? "Privacidad" : "Privacy policy"}
        </a>
      </p>
    </div>
  );
}
