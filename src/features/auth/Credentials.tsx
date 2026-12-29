import { useState } from "react";
import { useForm } from "react-hook-form";
import { ArrowRight, LockKeyhole } from "lucide-react";
import { Brand } from "../../components/Brand";
type LoginFields = { identifier: string; password: string; next: string; repeat: string };
export function Credentials({
  example,
  notice = "",
  change = false,
  submit,
  leave,
}: {
  example?: LoginFields;
  notice?: string;
  change?: boolean;
  submit: (fields: LoginFields) => Promise<void>;
  leave?: () => void;
}) {
  const [show, setShow] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { isSubmitting, errors },
    setError,
    reset,
  } = useForm<LoginFields>(example ? { defaultValues: example } : {});
  return (
    <main className="credentials">
      <div className="sign-in">
        <Brand />
        <form
          autoComplete={example ? "off" : "on"}
          className="editor"
          onSubmit={handleSubmit(async (values) => {
            try {
              await submit(values);
              reset();
            } catch (error) {
              setError("root", {
                message:
                  (change ||
                    (error instanceof Error && error.message.startsWith("Too many requests"))) &&
                  error instanceof Error
                    ? error.message
                    : "Unable to sign in. Check your credentials and connection.",
              });
            }
          })}
        >
          <LockKeyhole size={25} aria-hidden />
          <h1>{change ? "Change password" : "Sign in"}</h1>
          <p>
            {example
              ? "Local walkthrough with generated sample values. No login or password change will be sent."
              : change
                ? "Choose a new password of at least 12 characters to access your workspace."
                : "Sign in with your assigned email address or Employee ID."}
          </p>
          {notice && <output>{notice}</output>}
          {!change && (
            <label>
              Email or Employee ID
              <input
                type="text"
                required
                readOnly={!!example}
                autoCapitalize="none"
                spellCheck={false}
                maxLength={254}
                autoComplete={example ? "off" : "username"}
                {...register("identifier")}
              />
            </label>
          )}
          <label>
            {change ? "Temporary password" : "Password"}
            <input
              type={show ? "text" : "password"}
              required
              readOnly={!!example}
              autoComplete={example ? "off" : "current-password"}
              {...register("password")}
            />
          </label>
          {change && (
            <>
              <label>
                New password
                <input
                  type={show ? "text" : "password"}
                  required
                  minLength={12}
                  maxLength={72}
                  readOnly={!!example}
                  autoComplete={example ? "off" : "new-password"}
                  {...register("next")}
                />
              </label>
              <label>
                Confirm password
                <input
                  type={show ? "text" : "password"}
                  required
                  readOnly={!!example}
                  autoComplete={example ? "off" : "new-password"}
                  {...register("repeat", {
                    validate: (s, fields) =>
                      (s === fields.next && s !== fields.password) ||
                      "Passwords must match and differ from the temporary one.",
                  })}
                />
              </label>
            </>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={show}
              onChange={(event) => setShow(event.target.checked)}
            />
            Show password{change ? "s" : ""}
          </label>
          {(errors.root || errors.repeat) && (
            <p role="alert">{errors.repeat?.message ?? errors.root?.message}</p>
          )}
          <button disabled={isSubmitting} className="primary">
            {isSubmitting
              ? "Please wait…"
              : example
                ? change
                  ? "Open sample fleet"
                  : "Preview first sign-in"
                : change
                  ? "Change password"
                  : "Sign in"}{" "}
            <ArrowRight size={17} />
          </button>
          {leave ? (
            <button type="button" disabled={isSubmitting} onClick={leave}>
              {example ? "Back to preview" : "Sign out"}
            </button>
          ) : (
            <small>For access or password help, contact your administrator.</small>
          )}
        </form>
      </div>
    </main>
  );
}
