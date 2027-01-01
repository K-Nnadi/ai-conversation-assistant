import { Button, Select, TextInput } from "@mantine/core";
import {
  INTERVIEW_ROLE_FAMILY_NAMES,
  findInterviewRoleFamily,
  rolesForFamily,
} from "@conversation-assistant/shared";
import { useMemo, useState } from "react";
import {
  customFamilyNames,
  customRolesForFamily,
  loadCustomInterviewRoles,
  saveCustomInterviewRole,
} from "./custom-roles";

const ADD_FAMILY = "Add my own field";
const ADD_ROLE = "Add my own role";

interface InterviewRolePickerProps {
  family: string;
  role: string;
  disabled?: boolean;
  onChange: (next: { family: string; role: string }) => void;
}

export function InterviewRolePicker({
  family,
  role,
  disabled,
  onChange,
}: InterviewRolePickerProps) {
  const [customRoles, setCustomRoles] = useState(loadCustomInterviewRoles);
  const [addingFamily, setAddingFamily] = useState(false);
  const [addingRole, setAddingRole] = useState(false);
  const [familyDraft, setFamilyDraft] = useState("");
  const [roleDraft, setRoleDraft] = useState("");

  const resolvedFamily = family.trim() || findInterviewRoleFamily(role);
  const familyOptions = useMemo(() => {
    const names = [
      ...INTERVIEW_ROLE_FAMILY_NAMES,
      ...customFamilyNames(customRoles).filter(
        (name) => !INTERVIEW_ROLE_FAMILY_NAMES.includes(name),
      ),
    ];
    if (resolvedFamily && !names.includes(resolvedFamily)) {
      names.push(resolvedFamily);
    }
    return [...names, ADD_FAMILY];
  }, [customRoles, resolvedFamily]);

  const roleOptions = useMemo(() => {
    const listed = rolesForFamily(
      resolvedFamily,
      customRolesForFamily(resolvedFamily, customRoles),
    );
    if (role.trim() && !listed.includes(role.trim())) {
      listed.push(role.trim());
    }
    return resolvedFamily ? [...listed, ADD_ROLE] : [];
  }, [customRoles, resolvedFamily, role]);

  function commitFamily(nextFamily: string) {
    const trimmed = nextFamily.trim();
    if (!trimmed) {
      return;
    }
    setAddingFamily(false);
    setFamilyDraft("");
    setAddingRole(false);
    onChange({ family: trimmed, role: "" });
  }

  function commitRole(nextRole: string) {
    const trimmed = nextRole.trim();
    if (!trimmed || !resolvedFamily) {
      return;
    }
    const saved = saveCustomInterviewRole(resolvedFamily, trimmed);
    setCustomRoles(saved);
    setAddingRole(false);
    setRoleDraft("");
    onChange({ family: resolvedFamily, role: trimmed });
  }

  return (
    <>
      <Select
        label="Role field"
        variant="unstyled"
        placeholder="Select a field"
        searchable
        data={familyOptions}
        value={addingFamily ? ADD_FAMILY : resolvedFamily || null}
        disabled={disabled}
        onChange={(value) => {
          if (!value) {
            return;
          }
          if (value === ADD_FAMILY) {
            setAddingFamily(true);
            setAddingRole(false);
            return;
          }
          setAddingFamily(false);
          setAddingRole(false);
          onChange({
            family: value,
            role: findInterviewRoleFamily(role) === value ? role : "",
          });
        }}
      />
      {addingFamily ? (
        <>
          <TextInput
            mt="xs"
            label="Your field"
            variant="unstyled"
            placeholder="e.g. Veterinary care"
            value={familyDraft}
            disabled={disabled}
            onChange={(event) => setFamilyDraft(event.currentTarget.value)}
          />
          <Button
            mt="xs"
            size="xs"
            radius="xl"
            disabled={disabled || !familyDraft.trim()}
            onClick={() => commitFamily(familyDraft)}
          >
            Use this field
          </Button>
        </>
      ) : null}
      {resolvedFamily && !addingFamily ? (
        <Select
          mt="xs"
          label="Interview role"
          variant="unstyled"
          placeholder="Select the role"
          searchable
          data={roleOptions}
          value={addingRole ? ADD_ROLE : role.trim() || null}
          disabled={disabled}
          onChange={(value) => {
            if (!value) {
              return;
            }
            if (value === ADD_ROLE) {
              setAddingRole(true);
              return;
            }
            setAddingRole(false);
            onChange({ family: resolvedFamily, role: value });
          }}
        />
      ) : null}
      {addingRole ? (
        <>
          <TextInput
            mt="xs"
            label="Your role"
            variant="unstyled"
            placeholder="e.g. ICU nurse"
            value={roleDraft}
            disabled={disabled}
            onChange={(event) => setRoleDraft(event.currentTarget.value)}
          />
          <Button
            mt="xs"
            size="xs"
            radius="xl"
            disabled={disabled || !roleDraft.trim()}
            onClick={() => commitRole(roleDraft)}
          >
            Save this role
          </Button>
        </>
      ) : null}
    </>
  );
}
