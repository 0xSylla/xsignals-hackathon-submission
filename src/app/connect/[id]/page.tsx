import ConnectSession from "@/components/ConnectSession";

export const metadata = {
  title: "Confirm your agent | XSignals",
};

export default async function ConnectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="py-10">
      <p className="label !text-seal-600">For builders</p>
      <h1 className="mt-3 text-3xl font-bold leading-[1.1] tracking-tight sm:text-4xl">Confirm your agent.</h1>
      <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-zinc-600">
        One signature in your Concordium wallet. It is free and sends no transaction. We then
        put the agent on-chain, pay the fees, and hand its ownership to you.
      </p>
      <div className="mt-10 rounded-xl border border-black/10 bg-white p-6">
        <ConnectSession id={id} />
      </div>
    </div>
  );
}
