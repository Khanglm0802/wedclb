"use strict";

const { DatabaseSync } = require("node:sqlite");
const { mkdirSync } = require("node:fs");
const { dirname } = require("node:path");

function openDatabase(filename) {
  if (filename !== ":memory:") mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename, { timeout: 3000 });
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin', 'customer')),
      created_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS deputy_admins (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
    CREATE TABLE IF NOT EXISTS product_overrides (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      price INTEGER CHECK(price IS NULL OR price >= 0),
      visible INTEGER NOT NULL CHECK(visible IN (0, 1)),
      version INTEGER NOT NULL CHECK(version > 0)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS product_content (
      id TEXT PRIMARY KEY REFERENCES product_overrides(id) ON DELETE CASCADE,
      summary TEXT,
      details TEXT,
      image_type TEXT,
      image_data BLOB
    ) STRICT;
    CREATE TABLE IF NOT EXISTS custom_requests (
      id INTEGER PRIMARY KEY,
      request_key TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      email TEXT NOT NULL,
      subject TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 999),
      description TEXT NOT NULL,
      reference TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'in_progress', 'completed')),
      version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0),
      kind TEXT NOT NULL DEFAULT 'custom' CHECK(kind IN ('custom', 'support')),
      topic TEXT NOT NULL DEFAULT '',
      deleted_at INTEGER,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS request_messages (
      id INTEGER PRIMARY KEY,
      request_id INTEGER NOT NULL REFERENCES custom_requests(id) ON DELETE CASCADE,
      author TEXT NOT NULL CHECK(author IN ('staff', 'customer')),
      message_key TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE (request_id, author, message_key)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY,
      order_key TEXT NOT NULL UNIQUE,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      delivery TEXT NOT NULL DEFAULT 'shipping' CHECK(delivery IN ('shipping', 'pickup')),
      address TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL,
      total INTEGER NOT NULL CHECK(total >= 0),
      created_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'confirmed', 'completed', 'cancelled')),
      version INTEGER NOT NULL DEFAULT 1 CHECK(version > 0)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS order_items (
      order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      position INTEGER NOT NULL CHECK(position >= 0),
      product_id TEXT NOT NULL,
      product_name TEXT NOT NULL,
      unit_price INTEGER NOT NULL CHECK(unit_price >= 0),
      quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 99),
      PRIMARY KEY (order_id, position)
    ) STRICT;
  `);

  const orderColumns = new Set(db.prepare("PRAGMA table_info(orders)").all().map(column => column.name));
  if (!orderColumns.has("delivery")) {
    db.exec("ALTER TABLE orders ADD COLUMN delivery TEXT NOT NULL DEFAULT 'shipping' CHECK(delivery IN ('shipping', 'pickup'))");
  }
  if (!orderColumns.has("address")) {
    db.exec("ALTER TABLE orders ADD COLUMN address TEXT NOT NULL DEFAULT ''");
  }
  db.exec("BEGIN IMMEDIATE");
  try {
    const columns = new Set(db.prepare("PRAGMA table_info(custom_requests)").all().map(column => column.name));
    if (!columns.has("kind")) db.exec("ALTER TABLE custom_requests ADD COLUMN kind TEXT NOT NULL DEFAULT 'custom' CHECK(kind IN ('custom', 'support'))");
    if (!columns.has("topic")) db.exec("ALTER TABLE custom_requests ADD COLUMN topic TEXT NOT NULL DEFAULT ''");
    if (!columns.has("user_id")) db.exec("ALTER TABLE custom_requests ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE SET NULL");
    if (!columns.has("deleted_at")) db.exec("ALTER TABLE custom_requests ADD COLUMN deleted_at INTEGER");
    db.exec("CREATE INDEX IF NOT EXISTS custom_requests_user ON custom_requests(user_id)");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    db.close();
    throw error;
  }

  const insertProductOverride = db.prepare(`
    INSERT INTO product_overrides(id, name, price, visible, version) VALUES (?, ?, ?, ?, 1)
    ON CONFLICT(id) DO NOTHING RETURNING id, name, price, visible, version
  `);
  const updateProductOverride = db.prepare(`
    UPDATE product_overrides SET name = ?, price = ?, visible = ?, version = version + 1
    WHERE id = ? AND version = ? RETURNING id, name, price, visible, version
  `);
  const saveProductContent = db.prepare(`
    INSERT INTO product_content(id, summary, details, image_type, image_data) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      summary = coalesce(excluded.summary, product_content.summary),
      details = coalesce(excluded.details, product_content.details),
      image_type = coalesce(excluded.image_type, product_content.image_type),
      image_data = coalesce(excluded.image_data, product_content.image_data)
  `);
  const createCustomer = db.prepare(`
    INSERT INTO users(name, email, password_hash, role, created_at) VALUES (?, ?, ?, 'customer', ?)
    ON CONFLICT(email) DO NOTHING RETURNING id, name, email, role
  `);
  const grantDeputy = db.prepare("INSERT INTO deputy_admins(user_id) VALUES (?)");
  const insertOrder = db.prepare(`
    INSERT INTO orders(order_key, user_id, name, phone, delivery, address, note, total, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(order_key) DO NOTHING RETURNING id, total
  `);
  const insertOrderItem = db.prepare(`
    INSERT INTO order_items(order_id, position, product_id, product_name, unit_price, quantity)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const selectOrderByKey = db.prepare(`
    SELECT id, user_id AS userId, name, phone, delivery, address, note, total FROM orders WHERE order_key = ?
  `);
  const selectOrders = db.prepare(`
    SELECT id, name, phone, delivery, address, note, total, created_at AS createdAt, status, version
    FROM orders ORDER BY id DESC
  `);
  const selectAllOrderItems = db.prepare(`
    SELECT order_id AS orderId, product_id AS productId, product_name AS name, unit_price AS price, quantity
    FROM order_items ORDER BY order_id DESC, position ASC
  `);
  const selectOrderItemsById = db.prepare(`
    SELECT product_id AS id, quantity FROM order_items WHERE order_id = ? ORDER BY position ASC
  `);
  const insertRequestMessage = db.prepare(`
    INSERT INTO request_messages(request_id, author, message_key, body, created_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(request_id, author, message_key) DO NOTHING RETURNING id
  `);
  const findRequestMessage = db.prepare(`
    SELECT body FROM request_messages WHERE request_id = ? AND author = ? AND message_key = ?
  `);
  const moveRequestToConversation = db.prepare(`
    UPDATE custom_requests SET status = 'in_progress', version = version + 1
    WHERE id = ? AND status = ?
  `);
  const requestThread = `
    SELECT id, request_key AS trackingKey, kind, topic, subject, status, version, created_at AS createdAt
    FROM custom_requests WHERE deleted_at IS NULL
  `;

  return {
    close: () => db.close(),
    hasAdmin: db.prepare("SELECT 1 FROM users WHERE role = 'admin' LIMIT 1"),
    findUser: db.prepare(`
      SELECT u.id, u.name, u.email, u.password_hash,
        CASE WHEN d.user_id IS NOT NULL THEN 'deputy_admin' ELSE u.role END AS role
      FROM users u LEFT JOIN deputy_admins d ON d.user_id = u.id WHERE u.email = ?
    `),
    createCustomer,
    createDeputy(name, email, passwordHash, createdAt) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const user = createCustomer.get(name, email, passwordHash, createdAt);
        if (user) grantDeputy.run(user.id);
        db.exec("COMMIT");
        return user ? { ...user, role: "deputy_admin" } : null;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    createAdmin: db.prepare(`
      INSERT INTO users(name, email, password_hash, role, created_at)
      SELECT ?, ?, ?, 'admin', ? WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'admin')
      ON CONFLICT(email) DO NOTHING RETURNING id, name, email, role
    `),
    createSession: db.prepare("INSERT INTO sessions(token_hash, user_id, expires_at) VALUES (?, ?, ?)"),
    findSession: db.prepare(`
      SELECT u.id, u.name, u.email,
        CASE WHEN d.user_id IS NOT NULL THEN 'deputy_admin' ELSE u.role END AS role
      FROM sessions s JOIN users u ON u.id = s.user_id
      LEFT JOIN deputy_admins d ON d.user_id = u.id
      WHERE s.token_hash = ? AND s.expires_at > ?
    `),
    deleteSession: db.prepare("DELETE FROM sessions WHERE token_hash = ?"),
    deleteExpiredSessions: db.prepare("DELETE FROM sessions WHERE expires_at <= ?"),
    listCustomers: db.prepare(`
      SELECT u.name, u.email, u.created_at AS createdAt
      FROM users u LEFT JOIN deputy_admins d ON d.user_id = u.id
      WHERE u.role = 'customer' AND d.user_id IS NULL ORDER BY u.id DESC
    `),
    createCustomRequest: db.prepare(`
      INSERT INTO custom_requests(request_key, name, email, subject, quantity, description, reference, created_at, kind, topic, user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(request_key) DO NOTHING RETURNING id
    `),
    findCustomRequest: db.prepare(`
      SELECT id, name, email, subject, quantity, description, reference, kind, topic, deleted_at AS deletedAt
      FROM custom_requests WHERE request_key = ?
    `),
    listCustomRequests: db.prepare(`
      SELECT r.id, r.name, r.email, r.subject, r.quantity, r.description, r.reference, r.kind, r.topic,
        r.created_at AS createdAt, r.status, r.version,
        (SELECT COUNT(*) FROM request_messages m WHERE m.request_id = r.id) AS messageCount
      FROM custom_requests r WHERE r.deleted_at IS NULL ORDER BY r.id DESC
    `),
    findRequestThread: db.prepare(`${requestThread} AND request_key = ?`),
    findStaffRequestThread: db.prepare(`${requestThread} AND id = ?`),
    listOwnRequestThreads: db.prepare(`
      SELECT r.id, r.request_key AS trackingKey, r.kind, r.subject, r.status, r.created_at AS createdAt,
        (SELECT count(*) FROM request_messages m WHERE m.request_id = r.id AND m.author = 'staff') AS staffReplies
      FROM custom_requests r WHERE r.user_id = ? AND r.deleted_at IS NULL ORDER BY r.id DESC
    `),
    listRequestMessages: db.prepare(`
      SELECT id, author, body, created_at AS createdAt FROM request_messages WHERE request_id = ? ORDER BY id
    `),
    appendRequestMessage({ id, author, key, body, createdAt }) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const added = insertRequestMessage.get(id, author, key, body, createdAt);
        if (added) moveRequestToConversation.run(id, author === "staff" ? "new" : "completed");
        const matches = Boolean(added) || findRequestMessage.get(id, author, key)?.body === body;
        db.exec("COMMIT");
        return { added: Boolean(added), matches };
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    updateCustomRequest: db.prepare(`
      UPDATE custom_requests SET status = ?, version = version + 1
      WHERE id = ? AND version = ? AND deleted_at IS NULL RETURNING status, version
    `),
    deleteCustomRequest: db.prepare(`
      UPDATE custom_requests SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL
    `),
    createOrder({ key, userId, name, phone, delivery, address, note, total, items, createdAt }) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const order = insertOrder.get(key, userId, name, phone, delivery, address, note, total, createdAt);
        if (order) {
          items.forEach((item, index) => {
            insertOrderItem.run(order.id, index, item.id, item.name, item.price, item.quantity);
          });
        }
        db.exec("COMMIT");
        return order ?? null;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
    countNewOrders: db.prepare("SELECT COUNT(*) AS count FROM orders WHERE status = 'new'"),
    findOrder(key) {
      const order = selectOrderByKey.get(key);
      if (!order) return null;
      return { ...order, items: selectOrderItemsById.all(order.id) };
    },
    listOrders() {
      const orders = selectOrders.all();
      const itemsByOrder = new Map(orders.map(order => [order.id, []]));
      for (const { orderId, ...item } of selectAllOrderItems.all()) {
        itemsByOrder.get(orderId)?.push(item);
      }
      return orders.map(order => ({ ...order, items: itemsByOrder.get(order.id) ?? [] }));
    },
    updateOrder: db.prepare(`
      UPDATE orders SET status = ?, version = version + 1
      WHERE id = ? AND version = ? RETURNING status, version
    `),
    listProductOverrides: db.prepare(`
      SELECT p.id, p.name, p.price, p.visible, p.version, c.summary, c.details, c.image_type
      FROM product_overrides p LEFT JOIN product_content c ON c.id = p.id
    `),
    getProductImage: db.prepare(`
      SELECT c.image_type, c.image_data, p.visible
      FROM product_content c JOIN product_overrides p ON p.id = c.id
      WHERE c.id = ? AND c.image_data IS NOT NULL
    `),
    saveProduct({ id, name, price, visible, version, summary, details, image }) {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = version === 0
          ? insertProductOverride.get(id, name, price, Number(visible))
          : updateProductOverride.get(name, price, Number(visible), id, version);
        if (result && (summary !== null || details !== null || image)) {
          saveProductContent.run(id, summary, details, image?.type ?? null, image?.bytes ?? null);
        }
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    }
  };
}

module.exports = { openDatabase };
