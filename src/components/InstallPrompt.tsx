import { useEffect, useState } from "react";
import { Download, Share } from "lucide-react";
import { Button } from "@/components/ui/button";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
  return window.matchMedia("(display-mode: standalone)").matches || iosStandalone;
}

function isIos(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

// Offers a home-screen install. Chrome, Edge and Android browsers give an install
// prompt event; iPhone and iPad get a short Share -> Add to Home Screen hint.
export function InstallPrompt() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(isStandalone);
  const [ios] = useState(isIos);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setPromptEvent(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (installed) return null;

  if (promptEvent) {
    return (
      <div className="fade-up mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card/60 px-4 py-3">
        <div className="min-w-0 flex-1 text-[13px] leading-snug text-muted-foreground">
          Install Grid Down to play from your home screen, even without a signal.
        </div>
        <Button
          size="sm"
          className="h-9 shrink-0 gap-1.5"
          onClick={async () => {
            await promptEvent.prompt();
            const choice = await promptEvent.userChoice.catch(() => ({ outcome: "dismissed" }));
            if (choice.outcome === "accepted") setInstalled(true);
            setPromptEvent(null);
          }}
        >
          <Download className="h-3.5 w-3.5" />
          Install app
        </Button>
      </div>
    );
  }

  if (ios) {
    return (
      <div className="fade-up mt-6 flex items-start gap-2.5 rounded-xl border border-border bg-card/60 px-4 py-3 text-[13px] leading-relaxed text-muted-foreground">
        <Share className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
        <span>
          To install on your iPhone or iPad: tap the Share button, then{" "}
          <span className="text-foreground/85">Add to Home Screen</span>.
        </span>
      </div>
    );
  }

  return null;
}
