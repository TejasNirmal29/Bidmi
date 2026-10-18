const DELIVERY_ADDRESS_HEADER = "Iravya delivery details";
const DELIVERY_ADDRESS_FIELDS = [
  ["deliveryCompany", "Company / site"],
  ["deliveryContact", "Contact person"],
  ["deliveryPhone", "Phone"],
  ["deliveryStreet", "Street address"],
  ["deliveryCity", "City"],
  ["deliveryState", "State"],
  ["deliveryPincode", "PIN code"],
];

export function formatDeliveryLocation(values) {
  return [
    DELIVERY_ADDRESS_HEADER,
    ...DELIVERY_ADDRESS_FIELDS
      .map(([key, label]) => [label, String(values[key] ?? "").trim()])
      .filter(([, value]) => value)
      .map(([label, value]) => `${label}: ${value}`),
  ].join("\n");
}

export function parseDeliveryLocation(value) {
  const location = String(value ?? "").trim();
  if (!location.startsWith(`${DELIVERY_ADDRESS_HEADER}\n`)) {
    return { deliveryStreet: location };
  }

  const body = location.slice(DELIVERY_ADDRESS_HEADER.length + 1);
  const parsed = {};
  let activeField = null;
  body.split("\n").forEach((line) => {
    const field = DELIVERY_ADDRESS_FIELDS.find(([, label]) => line.startsWith(`${label}: `));
    if (field) {
      activeField = field[0];
      parsed[activeField] = line.slice(field[1].length + 2);
    } else if (activeField) {
      parsed[activeField] += `\n${line}`;
    }
  });
  return parsed;
}
