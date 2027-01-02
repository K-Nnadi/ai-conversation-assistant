import { Button, Group, Modal, Text, Title } from "@mantine/core";
import type { EntitlementSnapshot } from "./billing-client";
import {
  ALLOWANCE_EXHAUSTED_MESSAGE,
  formatPlanAllowance,
  formatPlanPrice,
  paidPlansFromCatalog,
  type BillingPlan,
} from "./entitlement-gate";

interface EntitlementExhaustedModalProps {
  opened: boolean;
  entitlement: EntitlementSnapshot | null;
  plans: BillingPlan[];
  busy: boolean;
  error: string | null;
  onCheckout: (plan: "session_pass" | "pro") => void;
  onRefresh: () => void;
  onCloseOverlay: () => void;
}

export function EntitlementExhaustedModal({
  opened,
  entitlement,
  plans,
  busy,
  error,
  onCheckout,
  onRefresh,
  onCloseOverlay,
}: EntitlementExhaustedModalProps) {
  const paidPlans = paidPlansFromCatalog(plans);

  return (
    <Modal
      opened={opened}
      onClose={() => undefined}
      title="Assistance time is up"
      centered
      radius="lg"
      size="92%"
      padding="md"
      overlayProps={{ backgroundOpacity: 0.72, blur: 10 }}
      closeOnClickOutside={false}
      closeOnEscape={false}
      withCloseButton={false}
      trapFocus
      returnFocus
      classNames={{
        content: "entitlement-modal-content",
        header: "history-modal-header",
        body: "entitlement-modal-body",
        title: "history-modal-title",
      }}
    >
      <Title order={4} mb="xs">
        Your remaining allowance is used up
      </Title>
      <Text size="sm" mb="sm">
        {entitlement
          ? `${entitlement.planName} has 0 min remaining.`
          : "This account has no remaining assistance time."}{" "}
        Listening, replies, and starting another session stay blocked until you
        buy more time or the allowance is restored.
      </Text>
      <Text size="sm" c="dimmed" mb="md">
        {ALLOWANCE_EXHAUSTED_MESSAGE}
      </Text>
      <div className="entitlement-plan-list">
        {paidPlans.map((plan) => (
          <div key={plan.id} className="entitlement-plan-card">
            <div>
              <Text size="sm" fw={650}>
                {plan.name}
              </Text>
              <Text size="xs" c="dimmed">
                {formatPlanAllowance(plan)} · {formatPlanPrice(plan)}
              </Text>
            </div>
            <Button
              size="xs"
              disabled={busy}
              onClick={() => {
                if (plan.id === "session_pass" || plan.id === "pro") {
                  onCheckout(plan.id);
                }
              }}
            >
              {plan.id === "pro" ? "Subscribe" : "Buy pass"}
            </Button>
          </div>
        ))}
      </div>
      {paidPlans.length === 0 ? (
        <Group gap="xs" mb="sm">
          <Button
            size="xs"
            disabled={busy}
            onClick={() => onCheckout("session_pass")}
          >
            Session pass
          </Button>
          <Button size="xs" disabled={busy} onClick={() => onCheckout("pro")}>
            Pro
          </Button>
        </Group>
      ) : null}
      {error ? (
        <Text size="sm" c="orange" mt="sm" role="alert">
          {error}
        </Text>
      ) : (
        <Text size="xs" c="dimmed" mt="sm">
          Checkout uses Stripe on the server. Payment is confirmed by webhook,
          not by the overlay. Refresh after paying to continue.
        </Text>
      )}
      <Group gap="xs" mt="md" grow>
        <Button variant="light" disabled={busy} onClick={onRefresh}>
          Refresh allowance
        </Button>
        <Button variant="subtle" onClick={onCloseOverlay}>
          Close overlay
        </Button>
      </Group>
    </Modal>
  );
}
