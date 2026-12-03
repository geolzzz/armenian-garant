import { getTranslations } from "next-intl/server";
import { Suspense } from "react";
import StubPage from "@/components/StubPage";
import { getAct } from "@/lib/data";

async function ActDetails({
  params,
}: {
  params: PageProps<"/[locale]/acts/[id]">["params"];
}) {
  const { id } = await params;
  const t = await getTranslations("Act");
  const act = await getAct(Number(id));
  return (
    <StubPage title={act ? act.title : t("title", { id })}>
      {act ? <p>{act.number}</p> : <p>{t("notLoaded")}</p>}
    </StubPage>
  );
}

export default function ActPage({ params }: PageProps<"/[locale]/acts/[id]">) {
  return (
    <Suspense>
      <ActDetails params={params} />
    </Suspense>
  );
}
