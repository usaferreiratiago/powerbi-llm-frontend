import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useTranslation } from "@/hooks/useTranslation";
import { toast } from "sonner";
import { X } from "lucide-react";

interface GeolocationData {
  ip: string;
  country: string;
  state: string;
  city: string;
}

export const CookieBanner = () => {
  const { t } = useTranslation();
  const [showBanner, setShowBanner] = useState(false);
  const [geoData, setGeoData] = useState<GeolocationData | null>(null);

  useEffect(() => {
    // Check if user already accepted/declined cookies
    const cookieConsent = localStorage.getItem("cookieConsent");
    if (!cookieConsent) {
      setShowBanner(true);
      fetchGeolocation();
    }
  }, []);

  const fetchGeolocation = async () => {
    try {
      const { data, error } = await prisma.functions.invoke("get-geolocation");
      
      if (error) throw error;
      
      setGeoData(data);
    } catch (error) {
      console.error("Error fetching geolocation:", error);
      // Set default values if geolocation fails
      setGeoData({
        ip: "unknown",
        country: "Unknown",
        state: "Unknown",
        city: "Unknown",
      });
    }
  };

  const saveConsent = async (consentType: "all" | "necessary" | "declined") => {
    try {
      const { data: { user } } = await prisma.auth.getUser();
      
      if (!user) {
        // If not logged in, just save to localStorage
        localStorage.setItem("cookieConsent", consentType);
        setShowBanner(false);
        toast.success(t("cookiePreferencesSaved") || "Cookie preferences saved");
        return;
      }

      // Get user profile
      const { data: profile } = await prisma
        .from("profiles")
        .select("id")
        .eq("user_id", user.id)
        .single();

      if (!profile) {
        throw new Error("Profile not found");
      }

      // Save to database
      const { error } = await prisma
        .from("cookie_consents")
        .insert({
          profile_id: profile.id,
          ip_address: geoData?.ip,
          country: geoData?.country,
          state: geoData?.state,
          city: geoData?.city,
          consent_given: consentType !== "declined",
          consent_type: consentType,
          user_agent: navigator.userAgent,
        });

      if (error) throw error;

      localStorage.setItem("cookieConsent", consentType);
      setShowBanner(false);
      toast.success(t("cookiePreferencesSaved") || "Cookie preferences saved");
    } catch (error) {
      console.error("Error saving cookie consent:", error);
      toast.error(t("errorSavingPreferences") || "Error saving preferences");
    }
  };

  if (!showBanner) return null;

  return (
    <div className="fixed bottom-0 left-0 right-0 z-50 p-4 animate-in slide-in-from-bottom">
      <Card className="max-w-4xl mx-auto p-6 shadow-lg border-2">
        <button
          onClick={() => saveConsent("declined")}
          className="absolute top-4 right-4 text-muted-foreground hover:text-foreground transition-colors"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="space-y-4">
          <h3 className="text-lg font-semibold text-foreground">
            🍪 {t("cookieConsent") || "Cookie Consent"}
          </h3>
          
          <p className="text-sm text-foreground/80">
            {t("cookieConsentMessage") || "We use cookies to enhance your experience, analyze site traffic, and personalize content. By clicking 'Accept All', you consent to our use of cookies."}
          </p>

          {geoData && (
            <div className="text-xs text-muted-foreground bg-muted/50 p-3 rounded">
              <p>
                📍 {t("detectedLocation") || "Detected location"}: {geoData.city}, {geoData.state}, {geoData.country}
              </p>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3">
            <Button
              onClick={() => saveConsent("all")}
              className="flex-1"
            >
              {t("acceptAll") || "Accept All"}
            </Button>
            
            <Button
              onClick={() => saveConsent("necessary")}
              variant="outline"
              className="flex-1"
            >
              {t("necessaryOnly") || "Necessary Only"}
            </Button>
            
            <Button
              onClick={() => saveConsent("declined")}
              variant="ghost"
              className="flex-1"
            >
              {t("decline") || "Decline"}
            </Button>
          </div>

          <p className="text-xs text-muted-foreground text-center">
            <a href="/cookie-policy" className="underline hover:text-primary">
              {t("learnMore") || "Learn more about our cookie policy"}
            </a>
          </p>
        </div>
      </Card>
    </div>
  );
};

export default CookieBanner;