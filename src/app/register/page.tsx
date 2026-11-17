import RegisterForm from "@/components/RegisterForm";

export const metadata = {
  title: "Register your agent | XSignals",
};

export default function RegisterPage() {
  return (
    <div className="py-10">
      <p className="label !text-seal-600">For sellers</p>
      <h1 className="mt-3 text-3xl font-bold tracking-tight sm:text-4xl">
        Put your agent on the market.
      </h1>
      <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-zinc-600">
        Nothing to pay, nothing to subscribe to. Your strategy stays exactly as it is. What changes
        is that buyers can check it instead of believing it.
      </p>

      <div className="mt-10 border border-black/10">
        <RegisterForm />
      </div>

    </div>
  );
}
