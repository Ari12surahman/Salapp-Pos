import { supabase } from '../supabase';

// Helper to convert PascalCase DB columns to lowercase keys
const mapKeysToLower = (data: any[]) => {
  return data.map(item => {
    const obj: any = {};
    Object.keys(item).forEach(key => {
      obj[key.toLowerCase()] = item[key];
    });
    return obj;
  });
};

// Helper untuk mendapatkan tanggal dalam zona waktu Asia/Jakarta (WIB)
export const getWIBDate = (date = new Date()) => {
  return new Date(date.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
};

export const getWIBDateStr = (date = new Date()) => {
  const d = getWIBDate(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const getPeriodStartDateWIB = (periode = 'mingguan', date = new Date()) => {
  const d = getWIBDate(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');

  if (periode === 'harian') {
    return `${y}-${m}-${day}`;
  }
  if (periode === 'bulanan') {
    return `${y}-${m}-01`;
  }
  // mingguan: cari hari Senin minggu ini (WIB)
  const dayOfWeek = d.getDay(); // 0 is Sunday, 1 is Monday ... 6 is Saturday
  const diffToMonday = (dayOfWeek === 0 ? -6 : 1) - dayOfWeek;
  d.setDate(d.getDate() + diffToMonday);

  const my = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const md = String(d.getDate()).padStart(2, '0');
  return `${my}-${mm}-${md}`;
};

export const supabaseServices = {
  getSantri: async () => {
    const { data, error } = await supabase.from('Data Santri').select('*');
    if (error) return { status: 'error', message: error.message };
    return { status: 'success', data: mapKeysToLower(data) };
  },

  getTabungan: async () => {
    let allData: any[] = [];
    let from = 0;
    const step = 1000;
    while (true) {
      const { data, error } = await supabase.from('Tabungan').select('*').range(from, from + step - 1);
      if (error) return { status: 'error', message: error.message };
      if (!data || data.length === 0) break;
      allData = allData.concat(data);
      if (data.length < step) break;
      from += step;
    }
    return { status: 'success', data: mapKeysToLower(allData) };
  },

  getWarung: async () => {
    const { data, error } = await supabase.from('Warung').select('*');
    if (error) return { status: 'error', message: error.message };
    return { status: 'success', data: mapKeysToLower(data) };
  },

  getProduk: async (param?: any) => {
    const warungId = typeof param === 'string' ? param : (param?.warungId || undefined);

    // If a specific warung is requested (and not ALL), query that warung directly
    if (warungId && warungId !== 'ALL') {
      const { data, error } = await supabase
        .from('Produk')
        .select('*')
        .eq('WarungID', warungId)
        .order('ID', { ascending: false });
      if (error) return { status: 'error', message: error.message };
      return { status: 'success', data: mapKeysToLower(data || []) };
    }

    // For ALL or no warungId, fetch in chunks to bypass Supabase 1000-row limit
    let allData: any[] = [];
    let from = 0;
    const step = 1000;
    while (true) {
      const { data, error } = await supabase
        .from('Produk')
        .select('*')
        .order('ID', { ascending: false })
        .range(from, from + step - 1);

      if (error) {
        if (allData.length > 0) break;
        return { status: 'error', message: error.message };
      }
      if (!data || data.length === 0) break;
      allData.push(...data);
      if (data.length < step) break;
      from += step;
    }
    return { status: 'success', data: mapKeysToLower(allData) };
  },

  getKategori: async () => {
    const { data, error } = await supabase.from('Kategori').select('*');
    if (error) return { status: 'error', message: error.message };
    return { status: 'success', data: mapKeysToLower(data) };
  },

  getUsers: async () => {
    const { data, error } = await supabase.from('Users').select('*');
    if (error) return { status: 'error', message: error.message };
    return { status: 'success', data: mapKeysToLower(data) };
  },

  getRoles: async () => {
    const { data, error } = await supabase.from('Roles').select('*');
    if (error) return { status: 'error', message: error.message };
    return { status: 'success', data: mapKeysToLower(data) };
  },

  getPengaturan: async () => {
    const { data, error } = await supabase.from('Pengaturan').select('*');
    if (error) return { status: 'error', message: error.message };
    return { status: 'success', data: mapKeysToLower(data) };
  },

  getTransaksi: async (payload?: any) => {
    let q = supabase.from('Transaksi').select('*').order('Waktu', { ascending: false });
    if (payload?.warungId && payload.warungId !== 'ALL') {
      q = q.eq('WarungID', payload.warungId);
    }
    const limitCount = payload?.limit ? Number(payload.limit) : 1000;
    q = q.limit(limitCount);
    const { data, error } = await q;
    if (error) return { status: 'error', message: error.message };
    return { status: 'success', data: mapKeysToLower(data) };
  },

  getDetailTransaksi: async (payload: any) => {
    const trxId = typeof payload === 'string' ? payload : (payload?.trxId || payload?.TrxID);
    if (!trxId) return { status: 'error', message: 'TrxID required' };
    const { data, error } = await supabase.from('DetailTransaksi').select('*').eq('TrxID', trxId);
    if (error) return { status: 'error', message: error.message };
    return { status: 'success', data: mapKeysToLower(data || []) };
  },

  getDashboard: async (payload: any) => {
    const warungId = payload?.warungId;

    // 1. Fetch Transaksi (Sort by Waktu DESC)
    let trxQuery = supabase.from('Transaksi').select('*').order('Waktu', { ascending: false });
    if (warungId && warungId !== 'ALL') trxQuery = trxQuery.eq('WarungID', warungId);
    const { data: trxData, error: trxError } = await trxQuery;
    if (trxError) return { status: 'error', message: trxError.message };

    // 2. Fetch Pencairan
    let penQuery = supabase.from('Pencairan').select('*');
    if (warungId && warungId !== 'ALL') penQuery = penQuery.eq('WarungID', warungId);
    const { data: penData } = await penQuery;

    // 3. Fetch Produk
    let prdQuery = supabase.from('Produk').select('*');
    if (warungId && warungId !== 'ALL') prdQuery = prdQuery.eq('WarungID', warungId);
    const { data: prdData } = await prdQuery;

    // 4. Fetch DetailTransaksi (For Top Products)
    let detailQuery = supabase.from('DetailTransaksi').select('*');
    // We can't directly filter DetailTransaksi by WarungID since it doesn't have it, 
    // but RLS will automatically filter it for us based on the user's role!
    // However, if user is ALL and selected a specific warung, we should manually filter by TrxID.
    const { data: detailData } = await detailQuery;

    let uangMasuk = 0;
    let uangMasukTunai = 0;
    let uangMasukQris = 0;
    let uangMasukVa = 0;
    let uangMasukTabungan = 0;
    let uangKeluar = 0;
    let stokHabis = 0;

    const currentMonth = new Date().getMonth();
    const currentYear = new Date().getFullYear();
    const today = new Date().toDateString();

    const trxMapped = mapKeysToLower(trxData || []);
    const penMapped = mapKeysToLower(penData || []);
    const prdMapped = mapKeysToLower(prdData || []);
    const detailMapped = mapKeysToLower(detailData || []);

    // Transaksi filtering
    let filteredTrxIds = new Set();
    trxMapped.forEach((t: any) => {
      // Calculate daily income by payment method
      const d = new Date(t.waktu);
      if (d.toDateString() === today) {
        if (t.statusambil !== "Batal" && t.statusambil !== "Menunggu Diambil") {
          const nom = Number(t.totalharga) || 0;
          const m = String(t.metode || 'Tunai').toLowerCase();
          uangMasuk += nom;
          if (m.includes('qris')) uangMasukQris += nom;
          else if (m.includes('tabungan')) uangMasukTabungan += nom;
          else if (m.includes('tunai') && !m.includes('transfer') && !m.includes('online')) uangMasukTunai += nom;
          else uangMasukVa += nom;
        }
      }
      filteredTrxIds.add(t.trxid);
    });

    // Pencairan filtering (Uang Keluar)
    penMapped.forEach((p: any) => {
      const d = new Date(p.waktupengajuan || p.waktuselesai);
      if (d.toDateString() === today && p.status === 'Selesai') {
        uangKeluar += Number(p.totaldana) || 0;
      }
    });

    // Stok Habis
    prdMapped.forEach((p: any) => {
      if (Number(p.stok) <= 0) stokHabis++;
    });

    // Keuntungan Bersih
    const keuntunganBersih = uangMasuk - uangKeluar;

    // Transaksi Terakhir (Top 5)
    const transaksiTerakhir = trxMapped.slice(0, 5);

    // Barang Paling Laris
    const productSales: Record<string, { nama: string, qty: number }> = {};
    detailMapped.forEach((d: any) => {
      // Only count details that belong to the filtered transactions (current warung context)
      if (filteredTrxIds.has(d.trxid)) {
        if (!productSales[d.namaproduk]) {
          productSales[d.namaproduk] = { nama: d.namaproduk, qty: 0 };
        }
        productSales[d.namaproduk].qty += Number(d.kuantitas) || 0;
      }
    });

    const barangLaris = Object.values(productSales)
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 5);

    return {
      status: "success",
      data: {
        totalTrx: trxMapped.filter((t: any) => new Date(t.waktu).toDateString() === today).length,
        uangMasuk,
        uangMasukTunai,
        uangMasukQris,
        uangMasukVa,
        uangMasukTabungan,
        uangMasukNonTunai: uangMasukQris + uangMasukVa + uangMasukTabungan,
        uangKeluar,
        keuntunganBersih,
        stokHabis,
        transaksiTerakhir,
        barangLaris,
        totalWarung: prdData ? new Set(prdMapped.map(p => p.warungid)).size : 0
      }
    };
  },

  hapusWarung: async (payload: any) => {
    const id = typeof payload === 'string' ? payload : payload.id;
    const { error } = await supabase.from('Warung').delete().eq('ID', id);
    if (error) return { status: 'error', message: error.message };
    return { status: 'success' };
  },
  hapusProduk: async (payload: any) => {
    const id = typeof payload === 'string' ? payload : payload.id;
    const { error } = await supabase.from('Produk').delete().eq('ID', id);
    if (error) return { status: 'error', message: error.message };
    return { status: 'success' };
  },
  hapusKategori: async (payload: any) => {
    const id = typeof payload === 'string' ? payload : payload.id;
    const { error } = await supabase.from('Kategori').delete().eq('ID', id);
    if (error) return { status: 'error', message: error.message };
    return { status: 'success' };
  },

  tambahWarung: async (payload: any) => {
    const newId = "W" + new Date().getTime();
    const { error } = await supabase.from('Warung').insert({
      ID: newId, Nama: payload.nama, Lokasi: payload.lokasi, PJ: payload.pj, Status: payload.status
    });
    if (error) return { status: 'error', message: error.message };
    return { status: 'success', id: newId };
  },

  editWarung: async (payload: any) => {
    const { error } = await supabase.from('Warung').update({
      Nama: payload.nama, Lokasi: payload.lokasi, PJ: payload.pj, Status: payload.status
    }).eq('ID', payload.id);
    if (error) return { status: 'error', message: error.message };
    return { status: 'success' };
  },

  tambahProduk: async (payload: any) => {
    const newId = "P" + Date.now();
    const { error } = await supabase.from('Produk').insert({
      ID: newId,
      WarungID: payload.warungId,
      Nama: payload.nama,
      Kategori: payload.kategori || "",
      HargaModal: Number(payload.hargaModal || 0),
      HargaJual: Number(payload.hargaJual || 0),
      Stok: Number(payload.stok || 0),
      Barcode: payload.barcode || "",
      Status: payload.status || "Aktif"
    });
    if (error) return { status: 'error', message: error.message };
    return { status: 'success', id: newId };
  },

  editProduk: async (payload: any) => {
    const { error } = await supabase.from('Produk').update({
      WarungID: payload.warungId,
      Nama: payload.nama,
      Kategori: payload.kategori || "",
      HargaModal: Number(payload.hargaModal || 0),
      HargaJual: Number(payload.hargaJual || 0),
      Stok: Number(payload.stok || 0),
      Barcode: payload.barcode || "",
      Status: payload.status || "Aktif"
    }).eq('ID', payload.id);
    if (error) return { status: 'error', message: error.message };
    return { status: 'success' };
  },

  tambahKategori: async (payload: any) => {
    const newId = "KAT" + new Date().getTime();
    const { error } = await supabase.from('Kategori').insert({
      ID: newId, Nama: payload.nama, WarungID: payload.warungId
    });
    if (error) return { status: 'error', message: error.message };
    return { status: 'success', id: newId };
  },

  login: async (payload: any) => {
    const cleanUsername = payload.username.trim();

    // 1. Fetch User Profile from public.Users first to get the correct Email
    const { data, error } = await supabase.from('Users').select('*').ilike('Username', cleanUsername);

    if (error || !data || data.length === 0) {
      console.error("Profile Fetch Error:", error || "User not found in public.Users");
      return { status: 'error', message: "Username tidak ditemukan." };
    }

    const userRow = data[0];

    // Determine actual email for auth
    const fallbackNew = `${cleanUsername.toLowerCase().replace(/\s/g, '')}@sistemkeuangan.com`;
    const fallbackOld = `${cleanUsername.toLowerCase().replace(/\s/g, '')}@sistemkeuangan.local`;
    const actualEmail = userRow.Email || userRow.email || fallbackNew;

    // 2. Authenticate with Supabase Auth
    let { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email: actualEmail,
      password: payload.password,
    });

    if (authError || !authData.user) {
      // Fallback for older accounts
      const { data: fallbackData, error: fallbackError } = await supabase.auth.signInWithPassword({
        email: fallbackOld,
        password: payload.password,
      });

      if (fallbackError || !fallbackData.user) {
        console.error("Login Error from Supabase Auth:", authError, fallbackError);
        return { status: 'error', message: "Password salah!" };
      }
      authData = fallbackData;
    }

    // 3. Fetch permissions from Roles
    let permissions = "pos"; // default
    if (userRow.Role) {
      const { data: roleData } = await supabase.from('Roles').select('Permissions').ilike('RoleName', userRow.Role);
      if (roleData && roleData.length > 0) permissions = roleData[0].Permissions;
    }

    const userObj = mapKeysToLower([userRow])[0];
    userObj.permissions = permissions;
    // Fix case issue for warungId since Zustand expects camelCase
    userObj.warungId = userObj.warungid;

    return {
      status: "success",
      user: userObj
    };
  },

  getPesananOnline: async (payload: any) => {
    let q = supabase.from('Transaksi').select('*').eq('Metode', 'Pesanan Online');
    if (payload?.warungId && payload.warungId !== 'ALL') q = q.eq('WarungID', payload.warungId);

    const { data, error } = await q;
    if (error) return { status: 'error', message: error.message };

    const orders = mapKeysToLower(data || []);
    if (orders.length > 0) {
      const trxIds = orders.map((o: any) => o.trxid);
      const { data: details } = await supabase.from('DetailTransaksi').select('*').in('TrxID', trxIds);
      if (details) {
        const detailsMapped = mapKeysToLower(details);
        orders.forEach((o: any) => {
          o.items = detailsMapped
            .filter((d: any) => d.trxid === o.trxid)
            .map((d: any) => ({
              nama: d.namaproduk,
              qty: d.kuantitas,
              harga: d.hargasatuan
            }));
        });
      }
    }

    return { status: 'success', data: orders };
  },

  updateStatusAmbil: async (payload: any) => {
    if (payload.trxIds && Array.isArray(payload.trxIds)) {
      const { error } = await supabase.from('Transaksi').update({ StatusAmbil: payload.status }).in('TrxID', payload.trxIds);
      if (error) return { status: 'error', message: error.message };
      return { status: 'success' };
    }
    const { error } = await supabase.from('Transaksi').update({ StatusAmbil: payload.status }).eq('TrxID', payload.trxId);
    if (error) return { status: 'error', message: error.message };
    return { status: 'success' };
  },

  hapusTransaksi: async (payload: any) => {
    if (!payload.trxIds || !payload.trxIds.length) return { status: 'success' };
    await supabase.from('DetailTransaksi').delete().in('TrxID', payload.trxIds);
    const { error } = await supabase.from('Transaksi').delete().in('TrxID', payload.trxIds);
    if (error) return { status: 'error', message: error.message };
    return { status: 'success' };
  },

  topupSaldo: async (payload: { nis: string; amount: number }) => {
    if (!payload.nis || !payload.amount) {
      return { status: "error", message: "NIS dan nominal topup wajib diisi" };
    }
    const cleanNis = String(payload.nis).trim().replace(/^0+/, '');
    const { data: santri } = await supabase
      .from('Data Santri')
      .select('nama, nis')
      .or(`nis.eq.${payload.nis},uid.eq.${payload.nis}`)
      .maybeSingle();

    const targetNis = santri?.nis || payload.nis;
    const targetNama = santri?.nama || 'Santri';

    const { error } = await supabase.from('Tabungan').insert({
      id: `TB-${new Date().getTime()}`,
      tanggal: getWIBDateStr(new Date()),
      nis: targetNis,
      nama: targetNama,
      jenis: 'Setor',
      nominal: Number(payload.amount),
      keterangan: 'Top Up Saldo POS Kasir'
    });

    if (error) return { status: 'error', message: error.message };

    // Hitung saldo terbaru
    const { data: allTab } = await supabase.from('Tabungan').select('jenis, nominal').eq('nis', targetNis);
    const newSaldo = (allTab || []).reduce((sum, t) => {
      const nom = Number(t.nominal || 0);
      const j = String(t.jenis || '').toLowerCase();
      return (j === 'tarik' || j === 'keluar') ? sum - nom : sum + nom;
    }, 0);

    return { status: "success", message: "Topup berhasil", newSaldo };
  },

  simpanTransaksiOffline: async (payload: any) => {
    // Validasi Saldo & Limit Tabungan (Harian, Mingguan, Bulanan)
    const isKasKamar = String(payload.santriId || '').startsWith('KAS-');
    if (payload.method === 'Tabungan' && payload.santriId) {
      const sNis = String(payload.santriId).trim();
      const sNisClean = sNis.replace(/^0+/, '');

      // 1. Cek saldo tabungan aktual di server terlebih dahulu agar tidak pernah terjadi saldo minus
      const { data: allTabunganSantri, error: tabCheckErr } = await supabase
        .from('Tabungan')
        .select('nominal, tanggal, jenis, keterangan')
        .or(`nis.eq.${sNis},nis.eq.${sNisClean}`);

      if (tabCheckErr) {
        return { status: 'error', message: `Gagal memverifikasi saldo tabungan: ${tabCheckErr.message}` };
      }

      const currentServerSaldo = (allTabunganSantri || []).reduce((sum, t) => {
        const nom = Number(t.nominal || 0);
        const j = String(t.jenis || '').toLowerCase().trim();
        const isWithdraw = j === 'tarik' || j === 'keluar' || j === 'debet' || j === 'debit';
        return isWithdraw ? sum - nom : sum + nom;
      }, 0);

      if (currentServerSaldo < Number(payload.total || 0)) {
        return {
          status: 'error',
          message: `Transaksi ditolak: Saldo tabungan tidak mencukupi (Saldo saat ini: Rp ${currentServerSaldo.toLocaleString('id-ID')}, Total belanja: Rp ${Number(payload.total || 0).toLocaleString('id-ID')}).`
        };
      }

      // 2. Cek Limit Jajan Periode (Dilewati untuk Akun Dompet Kas Kamar)
      if (!isKasKamar) {
        const [{ data: santri }, { data: configRow }] = await Promise.all([
          supabase.from('Data Santri').select('limit_jajan_harian, nama').eq('nis', payload.santriId).maybeSingle(),
          supabase.from('MasterConfig').select('nilai').eq('kunci', 'tabunganLimitConfig').maybeSingle()
        ]);

        let limitConfig: any = null;
        try {
          if (configRow?.nilai) limitConfig = JSON.parse(configRow.nilai);
        } catch (e) { }

        const override = limitConfig?.santriLimits?.[sNis] || limitConfig?.santriLimits?.[sNisClean];

        let limit = 0;
        let periode = 'harian';

        if (override && override.limit !== undefined) {
          limit = Number(override.limit);
          periode = override.periode || 'harian';
        } else if (limitConfig?.defaultLimit !== undefined && Number(limitConfig.defaultLimit) > 0) {
          limit = Number(limitConfig.defaultLimit);
          periode = limitConfig.defaultPeriode || 'harian';
        } else {
          limit = Number(santri?.limit_jajan_harian || 0);
          periode = (santri as any)?.limit_periode || limitConfig?.defaultPeriode || 'harian';
        }

        if (limit > 0) {
          const startDateStr = getPeriodStartDateWIB(periode);
          const periodeLabel = periode === 'mingguan' ? 'Mingguan (Reset Senin)' : periode === 'bulanan' ? 'Bulanan' : 'Harian';

          const totalJajanPeriod = (allTabunganSantri || []).reduce((sum, t) => {
            const j = String(t.jenis || '').toLowerCase().trim();
            const isWithdraw = j === 'tarik' || j === 'keluar' || j === 'debet' || j === 'debit';
            const tgl = String(t.tanggal || '').split('T')[0];
            const ket = String(t.keterangan || '').toLowerCase();
            const isJajan = ket.includes('kantin') || ket.includes('pos') || ket.includes('jajan') || ket.includes('belanja') || ket.includes('kasir') || ket.includes('trx-');
            return (isWithdraw && isJajan && tgl >= startDateStr) ? sum + Number(t.nominal || 0) : sum;
          }, 0);

          if (totalJajanPeriod + payload.total > limit) {
            const sisa = limit - totalJajanPeriod;
            return {
              status: 'error',
              message: `Transaksi ditolak: Melebihi batas kuota limit ${periodeLabel.toLowerCase()}. Sisa limit: Rp ${(sisa > 0 ? sisa : 0).toLocaleString('id-ID')}`
            };
          }
        }
      }
    }

    // Idempotency guard: jika orderId (QRIS/VA) sudah pernah tersimpan (oleh webhook atau polling sebelumnya), jangan simpan dobel!
    if (payload.orderId) {
      const { data: existingTrx } = await supabase
        .from('Transaksi')
        .select('TrxID')
        .eq('TrxID', payload.orderId)
        .maybeSingle();
      if (existingTrx) {
        return { status: 'success', data: { trxId: payload.orderId }, trxId: payload.orderId, alreadySaved: true };
      }
    }

    const trxId = payload.orderId || ("TRX-" + new Date().getTime());
    if (payload.method === 'Tabungan') {
      const { error: tabInsertErr } = await supabase.from('Tabungan').insert({
        id: `TB-${new Date().getTime()}`,
        tanggal: getWIBDateStr(new Date()),
        nis: payload.santriId,
        nama: payload.buyerName || 'Santri',
        jenis: 'Tarik',
        nominal: payload.total,
        keterangan: `Belanja Kantin (POS) [${trxId}]`
      });
      if (tabInsertErr) {
        return { status: 'error', message: tabInsertErr.message || 'Gagal memotong saldo tabungan santri.' };
      }
    }

    const { error } = await supabase.from('Transaksi').insert({
      TrxID: trxId, Waktu: new Date().toISOString(), SantriID: payload.santriId, WarungID: payload.warungId || "UNKNOWN",
      TotalHarga: payload.total, Metode: payload.method || "Tunai", StatusAmbil: "Sudah Diambil", Catatan: "", StatusPencairan: "Belum Diajukan"
    });
    if (error) {
      // Jika bentrok primary key TrxID (race condition tepat bersamaan dengan webhook), anggap sukses tanpa duplikasi
      if (payload.orderId && (error.code === '23505' || String(error.message || '').toLowerCase().includes('duplicate'))) {
        return { status: 'success', data: { trxId: payload.orderId }, trxId: payload.orderId, alreadySaved: true };
      }
      return { status: 'error', message: error.message };
    }

    for (const item of payload.items) {
      await supabase.from('DetailTransaksi').insert({
        TrxID: trxId, ProdukID: item.id, NamaProduk: item.name, HargaSatuan: item.price, Kuantitas: item.quantity, Subtotal: item.price * item.quantity
      });
      const { data: p } = await supabase.from('Produk').select('Stok').eq('ID', item.id).single();
      if (p) {
        await supabase.from('Produk').update({ Stok: Number(p.Stok) - item.quantity }).eq('ID', item.id);
      }
    }

    // Trigger Notification to Wali
    if (payload.santriId) {
      try {
        const itemNames = payload.items && payload.items.length > 0
          ? payload.items.map((i: any) => `${i.name} (${i.quantity})`).join(', ')
          : 'beberapa jajanan';
        fetch('https://sal-app-admin.vercel.app/api/notifikasi', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            nis: payload.santriId,
            title: 'Info Jajan Kantin',
            body: `Ananda ${payload.buyerName || 'Santri'} baru saja jajan di kantin berupa ${itemNames} senilai Rp ${Number(payload.total).toLocaleString('id-ID')} menggunakan ${payload.method || 'Tunai'}.`
          })
        }).catch(e => console.log('Push notif error:', e));
      } catch (e) {
        console.log('Failed to trigger notif', e);
      }
    }

    return { status: 'success' };
  },

  getPencairanEligible: async (payload: any) => {
    let q = supabase.from('Transaksi').select('*').eq('StatusPencairan', 'Belum Diajukan').neq('StatusAmbil', 'Batal').neq('Metode', 'Tunai');
    if (payload?.warungId && payload.warungId !== 'ALL') q = q.eq('WarungID', payload.warungId);
    const { data, error } = await q;
    if (error) return { status: 'error', message: error.message };
    return { status: 'success', data: mapKeysToLower(data) };
  },
  getRiwayatPencairan: async (payload: any) => {
    let q = supabase.from('Pencairan').select('*');
    if (payload?.warungId && payload.warungId !== 'ALL') q = q.eq('WarungID', payload.warungId);
    const { data, error } = await q;
    if (error) return { status: 'error', message: error.message };
    return { status: 'success', data: mapKeysToLower(data) };
  },
  ajukanPencairan: async (payload: any) => {
    const idPencairan = "PC-" + new Date().getTime();
    await supabase.from('Pencairan').insert({
      IDPencairan: idPencairan, WarungID: payload.warungId, WaktuPengajuan: new Date().toISOString(), TotalDana: payload.totalDana, Status: "Menunggu"
    });
    await supabase.from('Transaksi').update({ StatusPencairan: 'Sedang Diajukan', IDPencairan: idPencairan }).in('TrxID', payload.trxIds);

    // Langsung simpan rincian potongan ke MasterConfig.pencairanFeeHistory
    if (payload.totalPotongan !== undefined) {
      try {
        const { data: cfgRow } = await supabase.from('MasterConfig').select('nilai').eq('kunci', 'pencairanFeeHistory').maybeSingle();
        let historyObj: any = {};
        if (cfgRow?.nilai) {
          try {
            historyObj = typeof cfgRow.nilai === 'string' ? JSON.parse(cfgRow.nilai) : cfgRow.nilai;
          } catch {}
        }
        const nowIso = new Date().toISOString();
        historyObj[idPencairan] = {
          idPencairan: idPencairan,
          warungId: payload.warungId,
          warungName: payload.warungName || 'Warung',
          periodeBulan: payload.periodeBulan || nowIso.slice(0, 7),
          totalKotor: Number(payload.totalDana || 0),
          potonganAplikasi: Number(payload.potonganAplikasi || 0),
          potonganKader: Number(payload.potonganKader || 0),
          totalPotongan: Number(payload.totalPotongan || 0),
          totalBersih: Number(payload.totalBersih || (payload.totalDana - (payload.totalPotongan || 0))),
          sisaAplikasiSetelah: Number(payload.sisaAplikasiSetelah || 0),
          sisaKaderSetelah: Number(payload.sisaKaderSetelah || 0),
          waktuPengajuan: nowIso,
          status: 'Menunggu'
        };

        await supabase.from('MasterConfig').upsert({
          kunci: 'pencairanFeeHistory',
          nilai: JSON.stringify(historyObj)
        }, { onConflict: 'kunci' });
      } catch (err) {
        console.warn("Gagal menyimpan snapshot pencairanFeeHistory:", err);
      }
    }
    return { status: 'success' };
  },
  simpanPengaturan: async (payload: any) => {
    await supabase.from('Pengaturan').update({ Nilai: payload.domain }).eq('Kunci', 'pakasir_domain');
    await supabase.from('Pengaturan').update({ Nilai: payload.apikey }).eq('Kunci', 'pakasir_apikey');
    return { status: 'success' };
  },
  tambahUser: async (payload: any) => {
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      return data;
    } catch (e: any) {
      return { status: 'error', message: e.message };
    }
  },
  editUser: async (payload: any) => {
    try {
      const res = await fetch('/api/users', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      return data;
    } catch (e: any) {
      return { status: 'error', message: e.message };
    }
  },
  hapusUser: async (payload: any) => {
    const id = typeof payload === 'string' ? payload : payload.id;
    try {
      const res = await fetch(`/api/users?id=${id}`, { method: 'DELETE' });
      const data = await res.json();
      return data;
    } catch (e: any) {
      return { status: 'error', message: e.message };
    }
  },
  tambahRole: async (payload: any) => {
    const newId = "R" + new Date().getTime();
    const { error } = await supabase.from('Roles').insert({
      id: newId, RoleName: payload.roleName, Permissions: payload.permissions
    });
    if (error) return { status: 'error', message: error.message };
    return { status: 'success' };
  },
  editRole: async (payload: any) => {
    const { error } = await supabase.from('Roles').update({
      RoleName: payload.roleName, Permissions: payload.permissions
    }).eq('ID', payload.id);
    if (error) return { status: 'error', message: error.message };
    return { status: 'success' };
  },
  hapusRole: async (payload: any) => {
    const id = typeof payload === 'string' ? payload : payload.id;
    await supabase.from('Roles').delete().eq('ID', id);
    return { status: 'success' };
  },
  gantiPassword: async (payload: any) => {
    const { data, error } = await supabase.auth.updateUser({
      password: payload.newPassword
    });
    if (error) return { status: 'error', message: error.message };
    return { status: 'success' };
  },

  // Kas Warung API
  getKasWarung: async (payload: any) => {
    const warungId = payload?.warungId;
    let q = supabase.from('KasWarung').select('*').order('Tanggal', { ascending: false });
    if (warungId && warungId !== 'ALL') q = q.eq('WarungID', warungId);
    const { data, error } = await q;
    if (error) return { status: 'error', message: error.message };
    return { status: 'success', data: mapKeysToLower(data) };
  },
  tambahKasWarung: async (payload: any) => {
    const { error } = await supabase.from('KasWarung').insert({
      WarungID: payload.warungId,
      Tanggal: payload.tanggal,
      TipeKas: payload.tipeKas,
      Kategori: payload.kategori,
      Keterangan: payload.keterangan,
      Nominal: payload.nominal
    });
    if (error) return { status: 'error', message: error.message };
    return { status: 'success' };
  },
  hapusKasWarung: async (payload: any) => {
    const { error } = await supabase.from('KasWarung').delete().eq('id', payload.id);
    if (error) return { status: 'error', message: error.message };
    return { status: 'success' };
  },
  getKategoriKasWarung: async (payload: any) => {
    const warungId = payload?.warungId;
    let q = supabase.from('KategoriKasWarung').select('*');
    if (warungId && warungId !== 'ALL') q = q.eq('WarungID', warungId);
    const { data, error } = await q;
    if (error) return { status: 'error', message: error.message };
    return { status: 'success', data: mapKeysToLower(data) };
  },
  tambahKategoriKasWarung: async (payload: any) => {
    const { error } = await supabase.from('KategoriKasWarung').insert({
      WarungID: payload.warungId,
      Tipe: payload.tipe,
      Nama: payload.nama
    });
    if (error) return { status: 'error', message: error.message };
    return { status: 'success' };
  },
  hapusKategoriKasWarung: async (payload: any) => {
    const { error } = await supabase.from('KategoriKasWarung').delete().eq('id', payload.id);
    if (error) return { status: 'error', message: error.message };
    return { status: 'success' };
  }
};
