// Maps the callback redirect's short reason code to settings copy.
const callbackErrors: Record<string, string> = {
  cancelled: "Google connection was cancelled. Nothing changed.",
  scopes:
    "Wuff needs both Google Drive and Google Sheets access. Connect again and keep both boxes ticked.",
  expired: "That Google sign-in took too long. Connect again.",
  authorization: "Google could not finish connecting. Try again.",
};

export function googleCallbackMessage(params: {
  connected?: string;
  error?: string;
}) {
  if (params.error)
    return {
      error: callbackErrors[params.error] ?? callbackErrors.authorization,
    };
  if (params.connected) return { message: "Google Drive connected." };
  return {};
}
