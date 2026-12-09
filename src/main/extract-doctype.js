// n8n Code node: "Extract docType"
const item = $input.first().json;
const roles = item.docRoles || [];
const primary = roles.find(r => r.primary) || roles[0] || {};
return [{ json: { ...item, docType: primary.role || null } }];
