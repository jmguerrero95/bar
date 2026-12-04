import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Lock, ArrowLeft, Settings } from "lucide-react";
import { FEATURE_META, PLAN_CATALOG, type TenantFeatureKey } from "@app/shared";
import { useAuth } from "../lib/auth";
import { useBranch } from "../lib/branch";
import { Card } from "./ui/Card";
import { Button } from "./ui/Button";
import { Badge } from "./ui/Badge";

export function RequireFeature({
  feature,
  allowIfMultiBranch = false,
  children,
}: {
  feature: TenantFeatureKey;
  allowIfMultiBranch?: boolean;
  children: ReactNode;
}) {
  const { user, hasFeature } = useAuth();
  const { isMultiBranch } = useBranch();
  const navigate = useNavigate();

  const allowed =
    hasFeature(feature) || (allowIfMultiBranch && isMultiBranch);

  if (allowed) {
    return <>{children}</>;
  }

  const meta = FEATURE_META.find((f) => f.key === feature);
  const currentPlan = user?.tenantPlan ? PLAN_CATALOG[user.tenantPlan].name : "tu plan actual";

  return (
    <div className="max-w-lg mx-auto py-12 px-4">
      <Card className="p-6 text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-amber-500/15 text-amber-500 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <Badge tone="warning">{currentPlan}</Badge>
          <h1 className="text-xl font-bold font-display">
            Módulo no activo en tu plan
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            <strong>{meta?.label ?? "Esta función"}</strong> no está habilitada para{" "}
            <strong>{user?.tenantName ?? "este local"}</strong>.{" "}
            {meta?.description ? `${meta.description}.` : ""}
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 justify-center pt-2">
          <Button variant="secondary" onClick={() => navigate("/")}>
            <ArrowLeft className="w-4 h-4" />
            Ir al salón
          </Button>
          {user?.role === "OWNER" && (
            <Button onClick={() => navigate("/settings")}>
              <Settings className="w-4 h-4" />
              Ver mi plan en Ajustes
            </Button>
          )}
        </div>
      </Card>
    </div>
  );
}
