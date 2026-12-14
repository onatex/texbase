/// <reference path="../pb_data/types.d.ts" />

// Check the local hour without changing the schedule of other PocketBase jobs.
cronAdd("daily-delivery-report", "0 * * * *", () => {
  const recipient = $os.getenv("TEXBASE_DELIVERY_REPORT_EMAIL").trim();
  if (!recipient) return;

  const app = $app;
  const madrid = new Timezone("Europe/Madrid");
  const now = new DateTime().time().in(madrid);
  if (now.hour() !== 22) return;

  const today = now.format("2006-01-02");
  const yesterday = now.addDate(0, 0, -1).format("2006-01-02");
  const dayAfterTomorrow = now.addDate(0, 0, 2).format("2006-01-02");
  const dateLabel = now.format("02/01/2006");

  function deliveryDay(value) {
    const spanishDate = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(value);
    if (spanishDate) {
      const [, day, month, year] = spanishDate;
      return (year.length === 2 ? "20" + year : year) + "-" + month.padStart(2, "0") + "-" + day.padStart(2, "0");
    }
    if (!/^\d{4}-\d{2}-\d{2}(?:$|[T ])/.test(value)) return "";
    if (!/(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return value.slice(0, 10);

    const timestamp = new Date(value.replace(" ", "T"));
    if (!Number.isFinite(timestamp.getTime())) return "";
    return new DateTime(timestamp.toISOString()).time().in(madrid).format("2006-01-02");
  }

  try {
    const settings = app.settings();
    if (!settings.smtp.enabled) {
      throw new Error("Configura el SMTP antes de activar el informe de entregas.");
    }

    // Match the source of the existing Reporte de entregas. Include adjacent ISO
    // dates so timestamps with a timezone are classified by their date in Madrid.
    const delivered = app.findRecordsByFilter(
      "exclusives",
      'estat = "entregada" && ((data_entrega_real >= {:yesterday} && data_entrega_real < {:dayAfterTomorrow}) || data_entrega_real ~ "/")',
      "cliente,marca,exclusiva",
      0,
      0,
      { yesterday, dayAfterTomorrow },
    ).filter(record => deliveryDay(record.getString("data_entrega_real").trim()) === today);

    let totalUnits = 0;
    const lines = delivered.map(record => {
      const units = record.getInt("unitats");
      totalUnits += units;
      const customer = record.getString("cliente") || record.getString("marca") || "Sin cliente";
      const code = record.getString("exclusiva");
      const article = record.getString("article") || "Sin artículo";
      const note = record.getString("nota_entrega").trim();
      return customer + " | " + code + " | " + article + " | " + units + " ud." +
        (note ? "\n  Nota: " + note : "");
    });

    const text = lines.length
      ? dateLabel + " · " + delivered.length + " exclusivas · " + totalUnits + " unidades\n\n" +
        "Cliente | Exclusiva | Artículo | Unidades\n" + lines.join("\n")
      : dateLabel + "\n\nNo se han registrado entregas hoy.";
    app.newMailClient().send(new MailerMessage({
      from: { address: settings.meta.senderAddress, name: "Texbase" },
      to: [{ address: recipient }],
      subject: "Texbase · Entregas del " + dateLabel,
      text,
    }));
  } catch (error) {
    app.logger().error("daily-delivery-report", "date", today, "error", String(error));
  }
});
