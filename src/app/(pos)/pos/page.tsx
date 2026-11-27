"use client";

import React, { useState, useEffect, useRef } from "react";
import { toast } from 'sonner';
import Link from "next/link";
import { Search, ArrowLeft, ArrowRight, Trash2, CreditCard, Receipt, Loader2, Filter, QrCode, X, CheckCircle2, FileText, Download, LogOut, Camera, RefreshCw, ShoppingBag, ArrowUpRight , Copy, Wallet, Building2, ShieldCheck, History, Layers, Sparkles, Lock, Unlock, Key } from "lucide-react";
import { usePosStore, Product } from "@/store/posStore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDateID, formatDateTimeID } from "@/lib/utils";
import { formatRupiah } from "@/lib/format";
import { api } from "@/lib/api/axios";
import { QRCodeSVG } from "qrcode.react";
import { useAuthStore } from "@/store/authStore";
import { useRouter } from "next/navigation";
import { CameraScanner } from "@/components/ui/CameraScanner";
import { useAudio } from "@/hooks/useAudio";
import { useSyncStore } from "@/store/useSyncStore";
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from "@/lib/supabase";
import { getPeriodStartDateWIB, getWIBDateStr } from "@/lib/api/supabaseServices";

import { getBankLogo, getBankDisplayName, VA_CHANNELS } from "@/lib/bankLogos";
export { getBankLogo, getBankDisplayName, VA_CHANNELS };

export default function PosPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { cart, addToCart, removeFromCart, updateQuantity, clearCart: originalClearCart, getCartTotal } = usePosStore();
  const user = useAuthStore(state => state.user);

  useEffect(() => {
    const channelProduk = supabase
      .channel('realtime-produk-pos')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'Produk' }, () => {
        queryClient.invalidateQueries({ queryKey: ['products'] });
      })
      .subscribe();

    const channelConfig = supabase
      .channel('realtime-config-pos')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'MasterConfig' }, () => {
        queryClient.invalidateQueries({ queryKey: ['tabunganLimitConfig'] });
      })
      .subscribe();

    const channelTabungan = supabase
      .channel('realtime-tabungan-pos')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'Tabungan' }, () => {
        queryClient.invalidateQueries({ queryKey: ['tabunganMaster'] });
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channelProduk);
      supabase.removeChannel(channelConfig);
      supabase.removeChannel(channelTabungan);
    };
  }, [queryClient]);
  
  const [buyerId, setBuyerId] = useState("");
  const [buyerData, setBuyerData] = useState<{nama: string, saldo: number, sisaLimit?: number | null, periodeLabel?: string} | null>(null);
  
  const [isProcessing, setIsProcessing] = useState(false);
  const [lastTransaction, setLastTransaction] = useState<any>(null);
  const [showPrint, setShowPrint] = useState(false);
  const [showTempPrint, setShowTempPrint] = useState(false);
  const [scannerOpen, setScannerOpen] = useState<{ isOpen: boolean, target: 'product' | 'santri' }>({ isOpen: false, target: 'product' });

  const { playBeep, playDing, playError } = useAudio();
  const { addPending } = useSyncStore();
  const [cashAmount, setCashAmount] = useState<string>("");
  const [changeAmount, setChangeAmount] = useState<number>(0);

  // Modal Pilih Sumber Dana Kas / Ekskul (Multi-Kas 1 Kartu)
  const [modalMultiKasOpen, setModalMultiKasOpen] = useState(false);
  const [multiKasCandidates, setMultiKasCandidates] = useState<any[]>([]);
  const [activeQuickCekKasNis, setActiveQuickCekKasNis] = useState<string>("");

  // Quick Cek Saldo Kasir Modal
  const [modalCekSaldoOpen, setModalCekSaldoOpen] = useState(false);
  const [modalCekSaldoInput, setModalCekSaldoInput] = useState("");
  const [modalCekSaldoLoading, setModalCekSaldoLoading] = useState(false);
  const [quickCekUnlockedNisList, setQuickCekUnlockedNisList] = useState<string[]>([]);
  const [quickCekPinInput, setQuickCekPinInput] = useState("");
  const [quickCekPinError, setQuickCekPinError] = useState<string | null>(null);
  const [modalCekSaldoData, setModalCekSaldoData] = useState<{
    status: 'idle' | 'success' | 'error';
    nama?: string;
    nis?: string;
    kelas?: string;
    saldo?: number;
    pin?: string;
    isKamar?: boolean;
    hasPin?: boolean;
    message?: string;
    limitJajan?: number;
    sisaLimit?: number | null;
    periodeLabel?: string;
    mutasi?: Array<{ tanggal: string; jenis: string; nominal: number; keterangan: string }>;
    multiKasList?: Array<{
      nama: string;
      nis: string;
      kelas?: string;
      saldo: number;
      pin?: string;
      hasPin: boolean;
      isKamar: boolean;
      mutasi?: Array<{ tanggal: string; jenis: string; nominal: number; keterangan: string }>;
    }>;
  }>({ status: 'idle' });

  const { data: santriMasterData, isLoading: santriLoading, refetch: refetchSantri, isFetching: isFetchingSantri } = useQuery({
    queryKey: ['santriMaster'],
    queryFn: () => api.get('getSantri', { params: { spreadsheetId: "1jrUrg3DVS0migGJdWuzaRj4WJ65hS_ZSPG7y7bwPHe0" } }).then(res => res.data),
  });

  const { data: tabunganMasterData, refetch: refetchTabungan, isFetching: isFetchingTabungan } = useQuery({
    queryKey: ['tabunganMaster'],
    queryFn: () => api.get('getTabungan').then(res => res.data),
  });

  const { data: limitConfigData } = useQuery({
    queryKey: ['tabunganLimitConfig'],
    queryFn: async () => {
      const { data } = await supabase.from('MasterConfig').select('nilai').eq('kunci', 'tabunganLimitConfig').maybeSingle();
      if (!data?.nilai) return null;
      try {
        return JSON.parse(data.nilai);
      } catch (e) {
        return null;
      }
    },
    staleTime: 0,
  });

  const { pendingQueue, removePending } = useSyncStore();
  
  useEffect(() => {
    const handleOnline = async () => {
      if (pendingQueue.length > 0) {
        toast.info(`Menyinkronkan ${pendingQueue.length} transaksi offline...`);
        let successCount = 0;
        for (const trx of pendingQueue) {
          try {
            await api.post('simpanTransaksi', trx.payload);
            removePending(trx.id);
            successCount++;
          } catch (err) {
            console.error("Gagal sync transaksi", trx.id);
          }
        }
        if (successCount > 0) toast.success(`${successCount} transaksi offline tersinkronisasi!`);
      }
    };

    window.addEventListener('online', handleOnline);
    if (navigator.onLine && pendingQueue.length > 0) {
      handleOnline();
    }

    return () => window.removeEventListener('online', handleOnline);
  }, [pendingQueue, removePending]);

  const handleLogout = () => {
    localStorage.removeItem("userPermissions");
    if (useAuthStore.getState().logout) useAuthStore.getState().logout();
    router.push("/login");
  };

  // Checkout Alert State
  const [checkoutAlert, setCheckoutAlert] = useState<{ show: boolean, type: 'success' | 'error', title: string, message: string, nama?: string } | null>(null);
  
  const showCheckoutAlert = (type: 'success' | 'error', title: string, message: string, nama?: string) => {
    setCheckoutAlert({ show: true, type, title, message, nama });
    setTimeout(() => {
      setCheckoutAlert(null);
    }, 2500);
  };

  // Pakasir State
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("");
  const [pakasirData, setPakasirData] = useState<{ 
    step: string, 
    qrString: string | null, 
    loading: boolean, 
    url: string, 
    isPaid: boolean, 
    checkoutUrl: string,
    isSandbox?: boolean,
    orderId?: string,
    totalAmount?: number,
    adminFee?: number,
    instructions?: string,
    errorMessage?: string,
    detectedIp?: string
  }>({ 
    step: 'CHOOSE_METHOD', 
    qrString: null, 
    loading: false, 
    url: '', 
    isPaid: false, 
    checkoutUrl: '',
    isSandbox: false
  });
  const [pakasirTimeLeft, setPakasirTimeLeft] = useState(900);
  const pollingRef = useRef<NodeJS.Timeout | null>(null);
  const pollingInFlightRef = useRef(false);
  const settledOrdersRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    return () => {
      if (pollingRef.current) {
        clearInterval(pollingRef.current);
        pollingRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let timer: any;
    if ((pakasirData.step === 'SHOW_QR' || pakasirData.step === 'SHOW_VA') && pakasirTimeLeft > 0) {
      timer = setInterval(() => {
        setPakasirTimeLeft(prev => prev - 1);
      }, 1000);
    } else if (pakasirTimeLeft <= 0 && (pakasirData.step === 'SHOW_QR' || pakasirData.step === 'SHOW_VA')) {
      clearInterval(timer);
    }
    return () => clearInterval(timer);
  }, [pakasirData.step, pakasirTimeLeft]);

  // Closing State
  const [closingModalOpen, setClosingModalOpen] = useState(false);
  const [closingData, setClosingData] = useState<any>(null);
  const [closingLoading, setClosingLoading] = useState(false);
  
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [enteredPin, setEnteredPin] = useState("");
  const [pendingBuyer, setPendingBuyer] = useState<any>(null);

  const clearCart = () => {
    originalClearCart();
    setBuyerId("");
    setBuyerData(null);
    setPaymentModalOpen(false);
    setPakasirData({ step: 'CHOOSE_METHOD', qrString: null, loading: false, url: '', isPaid: false, checkoutUrl: '' });
    if (pollingRef.current) clearInterval(pollingRef.current);
  };
  const [search, setSearch] = useState("");

  const userWarungId = user?.warungId || (user as any)?.warungid;
  const { data: products = [], isLoading: loadingProducts, refetch: refetchProducts, isFetching: isFetchingProducts } = useQuery({
    queryKey: ['products', userWarungId],
    queryFn: () => api.get('getProduk', { warungId: userWarungId }).then(res => {
      if (res?.data) {
        return res.data
          .filter((p: any) => !user?.warungId || user.warungId === 'ALL' || p.warungid === user.warungId || p.WarungID === user.warungId)
          .map((p: any) => ({
            id: p.id,
            name: p.nama,
            price: p.hargajual !== undefined ? p.hargajual : p.jual,
            stock: p.stok,
            barcode: p.barcode?.toString(),
            category: p.kategori,
            warungId: p.warungid || p.WarungID
          }));
      }
      return [];
    }).catch(() => [
      { id: "P001", name: "Nasi Kuning Telur", price: 10000, stock: 50, category: "Makanan", barcode: "1111" },
      { id: "P002", name: "Es Teh Manis", price: 3000, stock: 100, category: "Minuman", barcode: "2222" },
      { id: "P003", name: "Kitab Safinah", price: 25000, stock: 20, category: "Kitab", barcode: "3333" },
    ])
  });

  const barcodeBufferRef = useRef("");
  const lastKeyTimeRef = useRef(0);
  const productsRef = useRef<any[]>([]);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      // Abaikan jika user sedang mengetik di dalam input/textarea
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      
      const currentTime = Date.now();
      // Reset buffer jika jeda antar ketikan lebih dari 100ms (berarti diketik manual oleh manusia)
      if (currentTime - lastKeyTimeRef.current > 100) {
        barcodeBufferRef.current = "";
      }
      lastKeyTimeRef.current = currentTime;

      if (e.key === 'Enter') {
        const barcode = barcodeBufferRef.current;
        if (barcode.length >= 3) {
          e.preventDefault(); // Mencegah action bawaan browser
          e.stopPropagation(); // Mencegah event turun ke element tombol di bawahnya (capture phase)
          
          const exactProduct = productsRef.current.find((p: any) => p.barcode === barcode);
          if (exactProduct) {
            addToCart(exactProduct);
            playBeep();
            toast.success(`${exactProduct.name} ditambahkan via scanner`);
          } else {
            playError();
            toast.error("Barcode tidak ditemukan: " + barcode);
          }
        }
        barcodeBufferRef.current = "";
        return;
      }

      // Hindari mendaftarkan tombol khusus (Shift, CapsLock, dll)
      if (e.key.length === 1) {
        // Jika sedang scan, hilangkan fokus dari tombol apapun yang sedang aktif agar aman dari klik tidak sengaja
        if (document.activeElement instanceof HTMLElement && !(document.activeElement instanceof HTMLInputElement) && !(document.activeElement instanceof HTMLTextAreaElement)) {
          document.activeElement.blur();
        }
        barcodeBufferRef.current += e.key;
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', handleKeyDown, { capture: true });
  }, [addToCart, playBeep, playError]);

  const filteredProducts = products.filter((p: any) => 
    p.name?.toLowerCase().includes(search.toLowerCase()) || 
    p.barcode?.includes(search)
  );

  const proceedWithSelectedSantri = async (foundSantri: any) => {
    let saldo = 0;
    let totalJajanPeriod = 0;

    const isKamar = String(foundSantri.nis || '').startsWith('KAS-') || (foundSantri.nama || '').toLowerCase().startsWith('kas ');
    const sNis = String(foundSantri.nis);
    const sNisClean = sNis.replace(/^0+/, '');

    let limitJajan = 0;
    let periode = 'harian';
    let periodeLabel = 'Hari Ini';
    let startDateStr = '';

    // Akun Dompet Kas Kamar / Ekskul tidak dikenakan limit jajan harian santri
    if (!isKamar) {
      let liveConfig = limitConfigData;
      try {
        const { data: cfgRow } = await supabase.from('MasterConfig').select('nilai').eq('kunci', 'tabunganLimitConfig').maybeSingle();
        if (cfgRow?.nilai) liveConfig = JSON.parse(cfgRow.nilai);
      } catch (e) {}

      const override = liveConfig?.santriLimits?.[sNis] || liveConfig?.santriLimits?.[sNisClean];
      if (override && override.limit !== undefined) {
        limitJajan = Number(override.limit);
        periode = override.periode || 'harian';
      } else if (liveConfig?.defaultLimit !== undefined && Number(liveConfig.defaultLimit) > 0) {
        limitJajan = Number(liveConfig.defaultLimit);
        periode = liveConfig.defaultPeriode || 'harian';
      } else {
        limitJajan = Number(foundSantri.limit_jajan_harian || 0);
        periode = foundSantri.limit_periode || liveConfig?.defaultPeriode || 'harian';
      }

      startDateStr = getPeriodStartDateWIB(periode);
      periodeLabel = periode === 'mingguan' ? 'Minggu Ini (Reset Senin)' : periode === 'bulanan' ? 'Bulan Ini' : 'Hari Ini';
    }

    let foundTabunganRows: any[] = [];
    try {
      const { data: directTab } = await supabase
        .from('Tabungan')
        .select('*')
        .or(`nis.eq.${sNis},nis.eq.${sNisClean}`)
        .order('tanggal', { ascending: false });
      if (directTab && directTab.length > 0) {
        foundTabunganRows = directTab;
      }
    } catch (e) {
      console.warn("Direct Supabase fetch fallback:", e);
    }

    if (foundTabunganRows.length === 0 && tabunganMasterData && Array.isArray(tabunganMasterData)) {
      foundTabunganRows = tabunganMasterData.filter((t: any) => 
        String(t.NIS || t.nis).replace(/^0+/, '') === sNisClean
      );
    }

    if (foundTabunganRows.length > 0) {
      saldo = foundTabunganRows.reduce((sum: number, t: any) => {
        const nom = Number(t.Nominal || t.nominal || t.Saldo || t.saldo || 0);
        const jenis = String(t.Jenis || t.jenis || 'Setor').toLowerCase();
        return (jenis === 'tarik' || jenis === 'keluar' || jenis === 'debet' || jenis === 'debit') ? sum - nom : sum + nom;
      }, 0);

      // Hitung jajan pada periode berjalan jika ada limit (hanya transaksi jajan/kantin/pos)
      if (limitJajan > 0) {
        totalJajanPeriod = foundTabunganRows.reduce((sum: number, t: any) => {
          const nom = Number(t.Nominal || t.nominal || t.Saldo || t.saldo || 0);
          const jenis = String(t.Jenis || t.jenis || 'Setor').toLowerCase().trim();
          const rawDate = t.Tanggal || t.tanggal || t.created_at || '';
          const tgl = String(rawDate).split('T')[0];
          const ket = String(t.Keterangan || t.keterangan || '').toLowerCase();
          
          const isWithdraw = jenis === 'tarik' || jenis === 'keluar' || jenis.includes('tarik') || jenis.includes('keluar') || jenis === 'debet' || jenis === 'debit';
          const isJajan = ket.includes('kantin') || ket.includes('pos') || ket.includes('jajan') || ket.includes('belanja') || ket.includes('kasir') || ket.includes('trx-');

          if (isWithdraw && isJajan && tgl >= startDateStr) {
            return sum + nom;
          }
          return sum;
        }, 0);
      }
    }

    const sisaLimitCalc = limitJajan > 0 ? (limitJajan - totalJajanPeriod) : null;
    setBuyerData({ 
      nama: foundSantri.nama, 
      saldo: saldo, 
      sisaLimit: sisaLimitCalc,
      periodeLabel: periodeLabel
    });
    setBuyerId(String(foundSantri.nis));
    
    if (saldo < getCartTotal()) {
      playError();
      showCheckoutAlert('error', 'SALDO TIDAK MENCUKUPI', `Saldo Saat Ini: Rp ${saldo.toLocaleString('id-ID')}`, foundSantri.nama);
    } else if (limitJajan > 0 && totalJajanPeriod >= limitJajan) {
      playError();
      showCheckoutAlert('error', `LIMIT ${periodeLabel.toUpperCase()} HABIS`, `Batas Limit: Rp ${limitJajan.toLocaleString('id-ID')} (${periodeLabel})\nSudah Terpakai: Rp ${totalJajanPeriod.toLocaleString('id-ID')}\nSisa Limit: Rp 0\n\n(Catatan: Saldo tabungan Rp ${saldo.toLocaleString('id-ID')} masih ada, namun kuota jajan periode ini telah habis)`, foundSantri.nama);
      setPendingBuyer(null);
      setPinModalOpen(false);
    } else if (limitJajan > 0 && (totalJajanPeriod + getCartTotal() > limitJajan)) {
      playError();
      const sisaLimit = limitJajan - totalJajanPeriod;
      showCheckoutAlert('error', 'MELEBIHI LIMIT TABUNGAN', `Batas Limit: Rp ${limitJajan.toLocaleString('id-ID')} (${periodeLabel})\nSisa Kuota Belanja: Rp ${(sisaLimit > 0 ? sisaLimit : 0).toLocaleString('id-ID')}\nTotal Belanja: Rp ${getCartTotal().toLocaleString('id-ID')}`, foundSantri.nama);
      setPendingBuyer(null);
      setPinModalOpen(false);
    } else {
      // Saldo dan Limit cukup, tampilkan modal PIN
      setPendingBuyer(foundSantri);
      setEnteredPin("");
      setPinModalOpen(true);
      setPaymentModalOpen(false); // Tutup modal pembayaran
      playDing();
    }
  };

  const openMultiKasSelection = async (candidates: any[]) => {
    playDing();
    toast.info(`Kartu Multi-Kas: Terdeteksi ${candidates.length} akun pada kartu ini.`);

    const enriched = await Promise.all(candidates.map(async (c: any) => {
      const sNis = String(c.nis || '');
      const sNisClean = sNis.replace(/^0+/, '');
      let foundRows: any[] = [];
      try {
        const { data: directTab } = await supabase
          .from('Tabungan')
          .select('*')
          .or(`nis.eq.${sNis},nis.eq.${sNisClean}`);
        if (directTab && directTab.length > 0) foundRows = directTab;
      } catch (e) {}

      if (foundRows.length === 0 && tabunganMasterData && Array.isArray(tabunganMasterData)) {
        foundRows = tabunganMasterData.filter((t: any) => 
          String(t.NIS || t.nis).replace(/^0+/, '') === sNisClean
        );
      }

      const saldo = foundRows.reduce((sum: number, t: any) => {
        const nom = Number(t.Nominal || t.nominal || t.Saldo || t.saldo || 0);
        const jenis = String(t.Jenis || t.jenis || 'Setor').toLowerCase();
        return (jenis === 'tarik' || jenis === 'keluar' || jenis === 'debet' || jenis === 'debit') ? sum - nom : sum + nom;
      }, 0);

      return {
        ...c,
        calculatedSaldo: saldo
      };
    }));

    setMultiKasCandidates(enriched);
    setModalMultiKasOpen(true);
  };

  const handleSelectMultiKasAccount = async (chosenSantri: any) => {
    setModalMultiKasOpen(false);
    await proceedWithSelectedSantri(chosenSantri);
  };

  const checkSantri = async (overrideId?: string) => {
    const idToCheck = overrideId || buyerId;
    if (!idToCheck) {
      toast.warning("Scan RFID terlebih dahulu!");
      return;
    }
    
    try {
      if (santriMasterData) {
        const idClean = String(idToCheck).trim();
        const idNoZero = idClean.replace(/^0+/, '').toLowerCase();
        const matchingSantri = santriMasterData.filter((s: any) => {
          const sNis = String(s.nis || '').trim();
          const sUid = String(s.uid || '').trim().toLowerCase();
          const sRfid = String(s.rfid || '').trim().toLowerCase();
          return sNis === idClean || sNis.replace(/^0+/, '') === idNoZero ||
                 sUid === idClean.toLowerCase() || sUid.replace(/^0+/, '') === idNoZero ||
                 sRfid === idClean.toLowerCase() || sRfid.replace(/^0+/, '') === idNoZero;
        });
        
        if (matchingSantri.length === 0) {
          toast.error("Santri atau Akun Kas tidak ditemukan di master data!");
          setBuyerData(null);
          playError();
          return;
        }

        if (matchingSantri.length > 1) {
          await openMultiKasSelection(matchingSantri);
          return;
        }

        await proceedWithSelectedSantri(matchingSantri[0]);
      } else {
        toast.error("Data master santri belum siap. Tunggu sebentar.");
      }
    } catch (err) {
      toast.error("Gagal mengecek data santri");
      playError();
    }
  };

  const handleQuickCekUnlockKas = (overridePin?: string) => {
    const inputVal = (overridePin !== undefined ? overridePin : quickCekPinInput).trim();
    if (!inputVal) return;

    const currentExpected = modalCekSaldoData.pin || '123456';
    if (inputVal === currentExpected) {
      if (modalCekSaldoData.nis) {
        setQuickCekUnlockedNisList(prev => [...prev.filter(n => n !== modalCekSaldoData.nis), modalCekSaldoData.nis!]);
      }
      setQuickCekPinInput("");
      setQuickCekPinError(null);
      playDing();
      toast.success(`Saldo kas ${modalCekSaldoData.nama} berhasil dibuka!`);
      return;
    }

    if (modalCekSaldoData.multiKasList && modalCekSaldoData.multiKasList.length > 1) {
      const matchedIdx = modalCekSaldoData.multiKasList.findIndex(mk => (mk.pin || '123456') === inputVal);
      if (matchedIdx !== -1) {
        const matched = modalCekSaldoData.multiKasList[matchedIdx];
        setActiveQuickCekKasNis(matched.nis);
        setModalCekSaldoData(prev => ({
          ...prev,
          nama: matched.nama,
          nis: matched.nis,
          kelas: matched.kelas,
          saldo: matched.saldo,
          pin: matched.pin,
          hasPin: matched.hasPin,
          mutasi: matched.mutasi
        }));
        setQuickCekUnlockedNisList(prev => [...prev.filter(n => n !== matched.nis), matched.nis]);
        setQuickCekPinInput("");
        setQuickCekPinError(null);
        playDing();
        toast.success(`Saldo kas ${matched.nama} berhasil dibuka!`);
        return;
      }
    }

    setQuickCekPinError("PIN Salah! Anda tidak memiliki izin untuk melihat saldo kas ini.");
    playError();
  };

  const handleQuickCekSaldo = async (id: string) => {
    if (!id) return;
    setModalCekSaldoLoading(true);
    setQuickCekUnlockedNisList([]);
    setQuickCekPinInput("");
    setQuickCekPinError(null);
    try {
      const cleanId = String(id).trim();
      const cleanNoZero = cleanId.replace(/^0+/, '').toLowerCase();

      let currentSantriList = santriMasterData;
      let currentTabunganList = tabunganMasterData;

      const matchSantriList = (list: any[]) => {
        if (!Array.isArray(list)) return [];
        const exactMatches = list.filter((s: any) => {
          const nis = String(s.nis || '').trim();
          const uid = String(s.uid || '').trim();
          const rfid = String(s.rfid || '').trim();
          return nis === cleanId || nis.replace(/^0+/, '') === cleanNoZero ||
                 uid.toLowerCase() === cleanId.toLowerCase() || uid.replace(/^0+/, '').toLowerCase() === cleanNoZero ||
                 rfid.toLowerCase() === cleanId.toLowerCase() || rfid.replace(/^0+/, '').toLowerCase() === cleanNoZero;
        });
        if (exactMatches.length > 0) return exactMatches;
        if (cleanId.length >= 2) {
          const q = cleanId.toLowerCase();
          return list.filter((s: any) => 
            String(s.nama || '').toLowerCase().includes(q) ||
            String(s.nis || '').toLowerCase().includes(q)
          );
        }
        return [];
      };

      let foundList = matchSantriList(currentSantriList);
      if (foundList.length === 0 || !currentTabunganList) {
        try {
          const [resS, resT] = await Promise.all([
            api.get('getSantri', { params: { spreadsheetId: "1jrUrg3DVS0migGJdWuzaRj4WJ65hS_ZSPG7y7bwPHe0" } }),
            api.get('getTabungan')
          ]);
          if (resS?.data) {
            currentSantriList = resS.data;
            foundList = matchSantriList(currentSantriList);
          }
          if (resT?.data) currentTabunganList = resT.data;
        } catch (fetchErr) {
          console.warn("Live fetch fallback error in quick cek saldo:", fetchErr);
        }
      }

      if (foundList.length > 0) {
        // Jika terdapat lebih dari 1 akun pada kartu ini (Multi-Kas)
        if (foundList.length > 1) {
          const enrichedMulti = await Promise.all(foundList.map(async (acc: any) => {
            const sNis = String(acc.nis || '');
            const sNisClean = sNis.replace(/^0+/, '');
            let fRows: any[] = [];
            try {
              const { data: dTab } = await supabase
                .from('Tabungan')
                .select('*')
                .or(`nis.eq.${sNis},nis.eq.${sNisClean}`)
                .order('tanggal', { ascending: false });
              if (dTab && dTab.length > 0) fRows = dTab;
            } catch (e) {}

            if (fRows.length === 0 && currentTabunganList && Array.isArray(currentTabunganList)) {
              fRows = currentTabunganList.filter((t: any) => 
                String(t.NIS || t.nis).replace(/^0+/, '') === sNisClean
              );
            }

            const accSaldo = fRows.reduce((sum: number, t: any) => {
              const nom = Number(t.Nominal || t.nominal || t.Saldo || t.saldo || 0);
              const jenis = String(t.Jenis || t.jenis || 'Setor').toLowerCase();
              return (jenis === 'tarik' || jenis === 'keluar' || jenis === 'debet') ? sum - nom : sum + nom;
            }, 0);

            const sRows = [...fRows].sort((a: any, b: any) => String(b.tanggal || '').localeCompare(String(a.tanggal || '')));
            const mRecent = sRows.slice(0, 3).map((t: any) => ({
              tanggal: t.tanggal || t.Tanggal || '-',
              jenis: t.jenis || t.Jenis || 'Setor',
              nominal: Number(t.nominal || t.Nominal || 0),
              keterangan: t.keterangan || t.Keterangan || ''
            }));

            const isK = String(acc.nis || '').startsWith('KAS-') || (acc.nama || '').toLowerCase().startsWith('kas ') || String(acc.kelas || '').toLowerCase() === 'asrama';

            return {
              nama: acc.nama,
              nis: acc.nis,
              kelas: acc.kelas,
              saldo: accSaldo,
              pin: acc.pin ? String(acc.pin) : '',
              hasPin: !!acc.pin,
              isKamar: isK,
              mutasi: mRecent
            };
          }));

          const primary = enrichedMulti[0];
          setActiveQuickCekKasNis(primary.nis);
          setModalCekSaldoData({
            status: 'success',
            nama: primary.nama,
            nis: primary.nis,
            kelas: primary.kelas,
            saldo: primary.saldo,
            pin: primary.pin,
            isKamar: true,
            hasPin: primary.hasPin,
            mutasi: primary.mutasi,
            multiKasList: enrichedMulti
          });
          playDing();
          setModalCekSaldoInput("");
          return;
        }

        // Single Match
        const found = foundList[0];
        const isKamar = String(found.nis || '').startsWith('KAS-') || 
                        (found.nama || '').toLowerCase().startsWith('kas ') || 
                        String(found.kelas || '').toLowerCase() === 'asrama';

        let saldo = 0;
        let recentMutasi: Array<{ tanggal: string; jenis: string; nominal: number; keterangan: string }> = [];
        let limitJajan = 0;
        let periode = 'harian';
        let periodeLabel = 'Hari Ini';
        let totalJajanPeriod = 0;

        const sNis = String(found.nis || '');
        const sNisClean = sNis.replace(/^0+/, '');

        let foundRows: any[] = [];
        try {
          const { data: directTab } = await supabase
            .from('Tabungan')
            .select('*')
            .or(`nis.eq.${sNis},nis.eq.${sNisClean}`)
            .order('tanggal', { ascending: false });
          if (directTab && directTab.length > 0) foundRows = directTab;
        } catch (e) {
          console.warn("Direct Supabase query error in cek saldo:", e);
        }

        if (foundRows.length === 0 && currentTabunganList && Array.isArray(currentTabunganList)) {
          foundRows = currentTabunganList.filter((t: any) => 
            String(t.NIS || t.nis).replace(/^0+/, '') === sNisClean
          );
        }

        if (foundRows.length > 0) {
          saldo = foundRows.reduce((sum: number, t: any) => {
            const nom = Number(t.Nominal || t.nominal || t.Saldo || t.saldo || 0);
            const jenis = String(t.Jenis || t.jenis || 'Setor').toLowerCase();
            return (jenis === 'tarik' || jenis === 'keluar' || jenis === 'debet') ? sum - nom : sum + nom;
          }, 0);

          const sortedRows = [...foundRows].sort((a: any, b: any) => {
            const dA = a.tanggal || a.Tanggal || '';
            const dB = b.tanggal || b.Tanggal || '';
            return dB.localeCompare(dA);
          });
          recentMutasi = sortedRows.slice(0, 3).map((t: any) => ({
            tanggal: t.tanggal || t.Tanggal || '-',
            jenis: t.jenis || t.Jenis || 'Setor',
            nominal: Number(t.nominal || t.Nominal || 0),
            keterangan: t.keterangan || t.Keterangan || ''
          }));
        }

        // Hitung limit jajan untuk santri (bukan kas kamar)
        if (!isKamar) {
          let liveConfig = limitConfigData;
          try {
            const { data: cfgRow } = await supabase.from('MasterConfig').select('nilai').eq('kunci', 'tabunganLimitConfig').maybeSingle();
            if (cfgRow?.nilai) liveConfig = JSON.parse(cfgRow.nilai);
          } catch (e) {}

          const override = liveConfig?.santriLimits?.[sNis] || liveConfig?.santriLimits?.[sNisClean];
          if (override && override.limit !== undefined) {
            limitJajan = Number(override.limit);
            periode = override.periode || 'harian';
          } else if (liveConfig?.defaultLimit !== undefined && Number(liveConfig.defaultLimit) > 0) {
            limitJajan = Number(liveConfig.defaultLimit);
            periode = liveConfig.defaultPeriode || 'harian';
          } else {
            limitJajan = Number(found.limit_jajan_harian || 0);
            periode = found.limit_periode || liveConfig?.defaultPeriode || 'harian';
          }

          let startDateStr = getPeriodStartDateWIB(periode);
          periodeLabel = periode === 'mingguan' ? 'Minggu Ini (Reset Senin)' : periode === 'bulanan' ? 'Bulan Ini' : 'Hari Ini';

          if (limitJajan > 0 && foundRows.length > 0) {
            totalJajanPeriod = foundRows.reduce((sum: number, t: any) => {
              const nom = Number(t.Nominal || t.nominal || t.Saldo || t.saldo || 0);
              const jenis = String(t.Jenis || t.jenis || 'Setor').toLowerCase().trim();
              const rawDate = t.Tanggal || t.tanggal || t.created_at || '';
              const tgl = String(rawDate).split('T')[0];
              const ket = String(t.Keterangan || t.keterangan || '').toLowerCase();
              
              const isWithdraw = jenis === 'tarik' || jenis === 'keluar' || jenis.includes('tarik') || jenis.includes('keluar') || jenis === 'debet' || jenis === 'debit';
              const isJajan = ket.includes('kantin') || ket.includes('pos') || ket.includes('jajan') || ket.includes('belanja') || ket.includes('kasir') || ket.includes('trx-');

              if (isWithdraw && isJajan && tgl >= startDateStr) {
                return sum + nom;
              }
              return sum;
            }, 0);
          }
        }

        const sisaLimitCalc = limitJajan > 0 ? (limitJajan - totalJajanPeriod) : null;

        setModalCekSaldoData({
          status: 'success',
          nama: found.nama,
          nis: found.nis,
          kelas: found.kelas,
          saldo: saldo,
          pin: found.pin ? String(found.pin) : '',
          isKamar: isKamar,
          hasPin: !!found.pin,
          limitJajan: limitJajan,
          sisaLimit: sisaLimitCalc,
          periodeLabel: periodeLabel,
          mutasi: recentMutasi,
          multiKasList: undefined
        });
        playDing();
        setModalCekSaldoInput("");
      } else {
        setModalCekSaldoData({ status: 'error', message: 'Kartu RFID tidak terdaftar di sistem' });
        playError();
        setModalCekSaldoInput("");
      }
    } catch (err) {
      setModalCekSaldoData({ status: 'error', message: 'Gagal mengecek saldo' });
      playError();
    } finally {
      setModalCekSaldoLoading(false);
    }
  };

  const handlePinInput = (num: string) => {
    if (enteredPin.length < 6) {
      setEnteredPin(prev => prev + num);
    }
  };

  const verifyPinLocal = () => {
    if (!pendingBuyer) return;
    
    // Cek PIN di database, jika kosong gunakan default NIS
    const correctPin = pendingBuyer.pin ? String(pendingBuyer.pin) : String(pendingBuyer.nis);
    
    if (enteredPin === correctPin) {
      // PIN Benar
      const saldo = buyerData?.saldo || 0;
      showCheckoutAlert('success', 'PEMBAYARAN BERHASIL', `Saldo Sisa: Rp ${(saldo - getCartTotal()).toLocaleString('id-ID')}`, pendingBuyer.nama);
      processCheckout('Tabungan', String(pendingBuyer.nis));
      setPinModalOpen(false);
      setPendingBuyer(null);
      setEnteredPin("");
    } else {
      // PIN Salah
      toast.error("PIN Salah!");
      playError();
      setEnteredPin("");
    }
  };

  // Keyboard listener untuk PIN Modal
  useEffect(() => {
    if (!pinModalOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        handlePinInput(e.key);
      } else if (e.key === 'Backspace') {
        setEnteredPin(prev => prev.slice(0, -1));
      } else if (e.key === 'Enter') {
        if (enteredPin.length >= 4) {
          verifyPinLocal();
        }
      } else if (e.key === 'Escape') {
        setPinModalOpen(false);
        setPendingBuyer(null);
        setEnteredPin("");
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pinModalOpen, enteredPin, pendingBuyer, buyerData]);

  const processCheckout = async (method = 'Tunai', specificBuyerId?: string, orderId?: string) => {
    setIsProcessing(true);
    try {
      const activeSantriId = specificBuyerId || buyerId || "GUEST";
      let fcmToken = null;
      let buyerName = buyerData?.nama || "GUEST";
      let exactNis = activeSantriId;

      if (santriMasterData && activeSantriId !== "GUEST") {
        const santri = santriMasterData.find((s: any) => String(s.nis).replace(/^0+/, '') === String(activeSantriId).replace(/^0+/, ''));
        if (santri) {
          fcmToken = santri.fcm_token;
          buyerName = santri.nama || buyerName;
          exactNis = santri.nis;
        }
      }

      const payload = {
        ...(orderId ? { orderId } : {}),
        santriId: exactNis,
        warungId: (user?.warungId === 'ALL' && cart.length > 0) ? (cart[0].warungId || 'ALL') : (user?.warungId || "UNKNOWN"),
        method: method,
        total: getCartTotal(),
        items: cart.map(c => ({ id: c.id, name: c.name, price: c.price, quantity: c.quantity })),
        fcmToken: fcmToken,
        buyerName: buyerName
      };
      
      let isOffline = false;
      try {
        const res = await api.post('simpanTransaksi', payload);
        if (res.status === "error" || (res.data && res.data.status === "error")) {
          throw new Error((res.data && res.data.message) || res.message || "Gagal menyimpan transaksi");
        }
        setLastTransaction({ ...payload, trxId: res.data?.trxId, waktu: formatDateTimeID(new Date()), method });
        
        if (method === 'Tabungan') {
          if (buyerData) {
            setBuyerData((prev: any) => prev ? { ...prev, saldo: prev.saldo - getCartTotal() } : prev);
          }
          if (typeof refetchTabungan === 'function') {
            refetchTabungan();
          }
        }
      } catch (err: any) {
        if (!navigator.onLine || err.message === "Network Error" || err.message === "Failed to fetch" || err.message?.includes("fetch")) {
          toast.warning("Koneksi terputus. Disimpan ke antrean offline.");
          addPending(payload);
          isOffline = true;
          setLastTransaction({ ...payload, trxId: "OFFLINE-" + Date.now(), waktu: formatDateTimeID(new Date()), method });
        } else {
          throw err;
        }
      }

      playDing();
      setShowPrint(true);
      clearCart();
    } catch (err: any) {
      playError();
      toast.error("Gagal: " + (err.message || "Terjadi kesalahan server"));
    } finally {
      setIsProcessing(false);
    }
  };

  const printTemporaryBill = () => {
    if (cart.length === 0) {
      toast.warning("Keranjang kosong!");
      return;
    }
    setShowTempPrint(true);
  };

  const pollPakasirStatus = (orderId: string, amount: number, currentMethod: string) => {
    if (pollingRef.current) {
      clearInterval(pollingRef.current);
      pollingRef.current = null;
    }
    pollingInFlightRef.current = false;

    pollingRef.current = setInterval(async () => {
      // Cegah overlapping request & cegah checkout dobel untuk orderId yang sama
      if (pollingInFlightRef.current || settledOrdersRef.current.has(orderId)) return;
      pollingInFlightRef.current = true;

      try {
        const res = await fetch('/api/wijayapay', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'checkStatus', data: { orderId } })
        }).then(r => r.json());
        
        if (res?.isPaid || res?.status === 'SUCCESS') {
          if (settledOrdersRef.current.has(orderId)) return;
          settledOrdersRef.current.add(orderId);

          if (pollingRef.current) {
            clearInterval(pollingRef.current);
            pollingRef.current = null;
          }
          setPakasirData(prev => ({ ...prev, isPaid: true, step: 'PAID' }));
          
          // Auto checkout sekali saja dengan orderId yang sama (idempotent)
          await processCheckout(getBankDisplayName(currentMethod) || currentMethod, undefined, orderId);

          // Tutup modal pembayaran otomatis setelah 1.2 detik agar tidak tersangkut di layar QRIS
          setTimeout(() => {
            setPaymentModalOpen(false);
          }, 1200);
        }
      } catch (err) {
        console.error("Polling error:", err);
      } finally {
        pollingInFlightRef.current = false;
      }
    }, 4000);
  };

  const generatePakasir = async (type: string) => {
    setPaymentMethod(type);
    setPakasirData(prev => ({ ...prev, loading: true, step: 'LOADING' }));
    try {
      const orderId = `POS-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const cartTotal = getCartTotal();
      let adminFee = 3500;
      if (type === 'qris') {
        adminFee = Math.ceil((cartTotal + 300) / 0.993) - cartTotal;
      } else if (type.includes('bca')) {
        adminFee = 4700;
      } else if (type.includes('alfamart') || type.includes('indomaret')) {
        adminFee = 3000;
      }
      // amount yang dikirim ke backend adalah cartTotal (net yang harus diterima warung)
      const amount = cartTotal;

      if (type === 'qris' && amount < 1000) {
        toast.error("Pembayaran QRIS minimal Rp 1.000 (ketentuan WijayaPay).");
        setPakasirData(prev => ({ ...prev, loading: false, step: 'CHOOSE_METHOD' }));
        return;
      }
      if (type !== 'qris' && amount < 10000) {
        toast.error("Pembayaran Virtual Account / Gerai Retail minimal Rp 10.000. Untuk total Rp 1.000 - Rp 9.999 silakan pilih QRIS.");
        setPakasirData(prev => ({ ...prev, loading: false, step: 'CHOOSE_VA' }));
        return;
      }

      const dbPayload = {
        orderId,
        santriId: buyerId || pendingBuyer?.nis || null,
        buyerName: buyerData?.nama || pendingBuyer?.nama || "Guest",
        total: amount,
        method: type,
        warungId: (user?.warungId === 'ALL' && cart.length > 0) ? (cart[0].warungId || 'ALL') : (user?.warungId || "UNKNOWN"),
        items: cart.map((c: any) => ({ id: c.id, name: c.name, price: c.price, quantity: c.quantity }))
      };

      const res = await fetch('/api/wijayapay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'requestPayment', data: dbPayload })
      }).then(r => r.json());

      if (res?.status === 'success' && res.payment) {
        const paymentData = res.payment;
        const qrString = paymentData.nomor_pembayaran || paymentData.va_number || paymentData.payment_number || paymentData.code || paymentData.qr_string || paymentData.checkout_url || null;
        const checkoutUrl = paymentData.checkout_url || paymentData.url || paymentData.how_to_pay_url;
        const actualTotalBayar = Number(paymentData.total_amount || paymentData.amount || amount);
        const actualAdminFee = Math.max(0, actualTotalBayar - amount);
        
        setPakasirTimeLeft(900);
        setPakasirData({
          step: (type === 'qris' || res.type === 'CHECKOUT') ? 'SHOW_QR' : 'SHOW_VA',
          qrString,
          url: checkoutUrl,
          loading: false,
          isPaid: false,
          checkoutUrl,
          isSandbox: false,
          orderId,
          totalAmount: actualTotalBayar,
          adminFee: actualAdminFee,
          instructions: paymentData.instructions || ''
        });
        pollPakasirStatus(orderId, amount, type);
      } else {
        const errMsg = res?.message || "Gagal memproses pembayaran";
        toast.error(errMsg);
        setPakasirData(prev => ({ 
          ...prev, 
          loading: false, 
          step: 'ERROR',
          errorMessage: errMsg,
          detectedIp: (errMsg.match(/(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})/) || [])[1] || ''
        }));
      }
    } catch (err: any) {
      const errMsg = err?.message || "Gagal menghubungi server";
      toast.error(errMsg);
      setPakasirData(prev => ({ 
        ...prev, 
        loading: false, 
        step: 'ERROR',
        errorMessage: errMsg,
        detectedIp: (errMsg.match(/(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})/) || [])[1] || ''
      }));
    }
  };

  const handlePayClick = () => {
    if (cart.length === 0) return;
    
    // Reset state bayar
    setBuyerData(null);
    setBuyerId("");
    setPakasirData({ step: 'CHOOSE_METHOD', qrString: null, loading: false, url: '', isPaid: false, checkoutUrl: '' });
    setPaymentModalOpen(true);
  };

  const handleClosing = async () => {
    setClosingModalOpen(true);
    setClosingLoading(true);
    try {
      const res = await api.get('getTransaksi');
      if (res && res.data) {
        const today = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD local
        
        let totalTunai = 0;
        let totalQris = 0;
        let totalVa = 0;
        let totalTabungan = 0;
        let count = 0;

        res.data.forEach((trx: any) => {
          // Check if same warung
          const wId = trx.warungid || trx.WarungID;
          if (user?.warungId !== 'ALL' && wId !== user?.warungId) return;

          // Check if today
          let trxDate = "";
          const wStr = String(trx.waktu || trx.Waktu);
          let parsedDate = new Date(wStr);
          if (parsedDate.toString() === "Invalid Date" && wStr.includes('/')) {
            const datePart = wStr.split(',')[0]; // "14/6/2026"
            const parts = datePart.split('/'); // ["14", "6", "2026"]
            if (parts.length === 3) {
              parsedDate = new Date(Number(parts[2]), Number(parts[1]) - 1, Number(parts[0]));
            }
          }
          if (parsedDate.toString() !== "Invalid Date") {
            trxDate = parsedDate.toLocaleDateString('en-CA');
          }

          if (trxDate === today) {
            const statusAmbil = String(trx.statusambil || trx.StatusAmbil || '');
            if (statusAmbil === 'Batal') return;
            count++;
            const total = Number(trx.totalharga || trx.TotalHarga || 0);
            const method = String(trx.metode || trx.Metode || "Tunai").toLowerCase();
            
            if (method.includes('qris')) totalQris += total;
            else if (method.includes('tabungan')) totalTabungan += total;
            else if (method.includes('tunai') && !method.includes('transfer') && !method.includes('online')) totalTunai += total;
            else totalVa += total;
          }
        });

        setClosingData({
          date: formatDateID(new Date()),
          count,
          totalTunai,
          totalQris,
          totalVa,
          totalTabungan,
          grandTotal: totalTunai + totalQris + totalVa + totalTabungan
        });
      }
    } catch (err) {
      toast.error("Gagal mengambil data transaksi harian.");
    } finally {
      setClosingLoading(false);
    }
  };

  const handleExportClosingCSV = () => {
    if (!closingData) return;
    
    const htmlTemplate = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
      <head>
      <!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>Rekap Tutup Kasir</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->
      <style>
        table { border-collapse: collapse; font-family: Arial, sans-serif; }
        th, td { border: 1px solid #000000; padding: 8px; font-size: 14px; }
        .header { background-color: #22c55e; color: #ffffff; font-size: 18px; font-weight: bold; text-align: center; }
        .label { font-weight: bold; background-color: #f3f4f6; }
        .val { text-align: right; }
        .grand-total-label { font-weight: bold; background-color: #e5e7eb; font-size: 16px; }
        .grand-total-val { font-weight: bold; background-color: #e5e7eb; font-size: 16px; text-align: right; color: #166534; }
      </style>
      </head>
      <body>
        <table>
          <tr><th colspan="2" class="header">LAPORAN TUTUP KASIR</th></tr>
          <tr><td class="label" width="150">Tanggal</td><td class="val" width="150">${closingData.date}</td></tr>
          <tr><td class="label">Total Transaksi</td><td class="val">${closingData.count}</td></tr>
          <tr><td class="label">Pendapatan Tunai</td><td class="val">Rp ${closingData.totalTunai.toLocaleString('id-ID')}</td></tr>
          <tr><td class="label">Pendapatan QRIS</td><td class="val">Rp ${closingData.totalQris.toLocaleString('id-ID')}</td></tr>
          <tr><td class="label">Virtual Account</td><td class="val">Rp ${closingData.totalVa.toLocaleString('id-ID')}</td></tr>
          <tr><td class="label">Potong Tabungan</td><td class="val">Rp ${closingData.totalTabungan.toLocaleString('id-ID')}</td></tr>
          <tr><td class="grand-total-label">GRAND TOTAL</td><td class="grand-total-val">Rp ${closingData.grandTotal.toLocaleString('id-ID')}</td></tr>
        </table>
      </body>
      </html>
    `;

    const blob = new Blob([htmlTemplate], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `Tutup_Kasir_${new Date().toLocaleDateString('en-CA')}.xls`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="flex w-full h-full relative">
      {/* LEFT & CENTER: PRODUCTS SECTION */}
      <div className="flex-1 flex flex-col bg-background border-r border-border min-w-0 print:hidden">
        {/* Topbar POS */}
        <header className="h-14 border-b border-border flex items-center px-2 lg:px-4 justify-between bg-card gap-2 sm:gap-4">
          <div className="flex items-center gap-2 lg:gap-4 shrink-0">
            <Link href="/" className="p-2 border border-border hover:bg-accent hover:text-accent-foreground transition-colors rounded-md" title="Kembali ke Menu Utama">
              <ArrowLeft className="w-5 h-5" />
            </Link>
            <h1 className="font-black text-lg lg:text-xl tracking-tighter uppercase hidden sm:block whitespace-nowrap">TERMINAL KASIR</h1>
          </div>

          {/* SEARCH BAR (Lebar & Responsif ke seluruh sisa header) */}
          <div className="flex-1 max-w-3xl min-w-0 mx-1 sm:mx-2">
            <div className="relative w-full">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input 
                ref={searchInputRef}
                placeholder="Scan Barcode / Cari Produk (F2)..." 
                className="pl-9 pr-9 bg-background uppercase font-mono w-full h-10 shadow-sm text-sm"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const val = e.currentTarget.value.trim();
                    if (val !== '') {
                      const exactBarcode = products.find((p: any) => p.barcode === val);
                      if (exactBarcode) {
                        if (Number(exactBarcode.stock) > 0) {
                          addToCart(exactBarcode);
                          playBeep();
                          setSearch("");
                        } else {
                          toast.error("Stok habis!");
                          playError();
                        }
                        return;
                      }
                      
                      const currentFiltered = products.filter((p: any) => 
                        p.name?.toLowerCase().includes(val.toLowerCase()) || 
                        p.barcode?.includes(val)
                      );

                      if (currentFiltered.length === 1) {
                        const p = currentFiltered[0];
                        if (Number(p.stock) > 0) {
                          addToCart(p);
                          playBeep();
                          setSearch("");
                        } else {
                          toast.error("Stok habis!");
                          playError();
                        }
                        return;
                      }
                      if (currentFiltered.length > 1) {
                        toast.warning("Ada beberapa produk yang mirip. Silakan klik produk yang dimaksud.");
                      } else {
                        toast.error("Produk tidak ditemukan!");
                        playError();
                      }
                    }
                  }
                }}
                autoFocus
              />
              <Button 
                variant="ghost" 
                size="icon" 
                className="absolute right-1 top-1/2 -translate-y-1/2 h-8 w-8 text-muted-foreground hover:text-primary"
                onClick={() => setScannerOpen({ isOpen: true, target: 'product' })}
                title="Buka Kamera Scanner Barcode"
              >
                <Camera className="w-4 h-4" />
              </Button>
            </div>
          </div>

          {/* ACTION BUTTONS */}
          <div className="flex items-center gap-2 shrink-0">
            <Button 
              variant="outline" 
              size="icon" 
              className="shrink-0"
              onClick={() => {
                refetchProducts();
                refetchSantri();
                refetchTabungan();
                toast.info("Menyinkronkan data terbaru...");
              }}
              disabled={isFetchingProducts || isFetchingSantri || isFetchingTabungan}
              title="Sinkronkan Data Produk & Saldo"
            >
              <RefreshCw className={`w-4 h-4 ${isFetchingProducts || isFetchingSantri || isFetchingTabungan ? "animate-spin" : ""}`} />
            </Button>
            <Button variant="outline" size="icon" className="shrink-0" title="Filter"><Filter className="w-4 h-4" /></Button>
            <Button variant="secondary" onClick={handleClosing} className="font-bold hidden lg:flex">
              TUTUP KASIR
            </Button>
            <Button variant="secondary" size="icon" onClick={handleClosing} className="lg:hidden shrink-0" title="Tutup Kasir">
              <FileText className="w-4 h-4" />
            </Button>
            <Button variant="destructive" size="icon" onClick={handleLogout} className="shrink-0 group relative" title="Logout">
              <LogOut className="w-4 h-4" />
              <span className="absolute -bottom-10 left-1/2 -translate-x-1/2 scale-0 group-hover:scale-100 transition-transform bg-foreground text-background px-2 py-1 text-xs font-mono">LOGOUT</span>
            </Button>
          </div>
        </header>

        {/* Product Grid */}
        <main className="flex-1 overflow-y-auto p-4 bg-muted/30 pb-28 lg:pb-4 relative">
          {loadingProducts ? (
            <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
              <Loader2 className="w-8 h-8 animate-spin mb-4" />
              <span className="font-mono text-sm uppercase tracking-widest">MEMUAT PRODUK...</span>
            </div>
          ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2">
            {filteredProducts.map((product: any) => (
              <div 
                key={product.id}
                onClick={() => { 
                  if (Number(product.stock) > 0) {
                    addToCart(product); 
                    playBeep(); 
                  } else {
                    toast.error("Stok habis!");
                    playError();
                  }
                }}
                className={`p-4 cursor-pointer hover:bg-primary hover:text-primary-foreground group transition-colors flex flex-col h-32 justify-between relative overflow-hidden ${Number(product.stock) === 0 ? "opacity-60 bg-muted cursor-not-allowed" : "bg-background"}`}
              >
                {Number(product.stock) <= 5 && Number(product.stock) > 0 && (
                  <div className="absolute top-2 right-2 bg-red-500 text-white text-[10px] font-bold px-1 rounded animate-pulse">SISA {product.stock}</div>
                )}
                {Number(product.stock) === 0 && (
                  <div className="absolute inset-0 flex items-center justify-center z-10 bg-background/50 backdrop-blur-[1px]">
                    <span className="bg-red-600 text-white font-black px-3 py-1 rotate-[-15deg] border-2 border-white shadow-lg text-sm">HABIS</span>
                  </div>
                )}
                <div className="flex justify-between items-start">
                  <span className="font-mono text-[10px] uppercase border border-current px-1 z-0">{product.category}</span>
                  <span className="font-mono text-[10px] text-muted-foreground group-hover:text-primary-foreground/70 z-0">STK:{product.stock}</span>
                </div>
                <div className="z-0">
                  <h3 className="font-bold leading-tight mb-1">{product.name}</h3>
                  <p className="font-mono text-sm">Rp {Number(product.price || 0).toLocaleString('id-ID')}</p>
                </div>
              </div>
            ))}
          </div>
          )}
        </main>
      </div>

      {/* RIGHT: CART SECTION (DESKTOP) */}
      <aside className="hidden lg:flex w-96 flex-col bg-background shrink-0 print:hidden border-l border-border">
        {/* Cart Items */}
        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-2">
          {cart.length === 0 ? (
            <div className="flex-1 flex items-center justify-center border-2 border-dashed border-border text-muted-foreground font-mono text-sm uppercase">
              Keranjang Kosong
            </div>
          ) : (
            cart.map(item => (
              <div key={item.id} className="flex flex-col border border-border p-3 gap-2">
                <div className="flex justify-between items-start">
                  <span className="font-bold text-sm uppercase">{item.name}</span>
                  <button onClick={() => removeFromCart(item.id)} className="text-destructive hover:bg-destructive/10 p-1" tabIndex={-1} onFocus={(e) => e.target.blur()}>
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex justify-between items-center mt-2">
                  <div className="flex items-center border border-border">
                    <button 
                      onClick={() => updateQuantity(item.id, item.quantity - 1)}
                      className="px-2 py-1 bg-muted hover:bg-accent font-mono"
                      tabIndex={-1} onFocus={(e) => e.target.blur()}
                    >-</button>
                    <span className="px-3 py-1 font-mono text-sm">{item.quantity}</span>
                    <button 
                      onClick={() => updateQuantity(item.id, item.quantity + 1)}
                      className="px-2 py-1 bg-muted hover:bg-accent font-mono"
                      tabIndex={-1} onFocus={(e) => e.target.blur()}
                    >+</button>
                  </div>
                  <span className="font-mono font-bold">Rp {Number((item.price || 0) * item.quantity).toLocaleString('id-ID')}</span>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Cart Footer / Checkout */}
        <div className="border-t-2 border-border p-4 bg-card flex flex-col gap-4">
          <div className="flex justify-between items-center">
            <span className="font-bold uppercase tracking-widest text-sm text-muted-foreground">TOTAL</span>
            <span className="text-3xl font-black tracking-tighter">
              Rp {Number(getCartTotal() || 0).toLocaleString('id-ID')}
            </span>
          </div>
          
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-12 w-full gap-2" onClick={clearCart}>
              <Trash2 className="w-4 h-4" /> Batal
            </Button>
            <Button variant="secondary" className="h-12 w-full gap-2" onClick={printTemporaryBill}>
              <Receipt className="w-4 h-4" /> Cetak
            </Button>
          </div>
          <Button 
            className="h-14 w-full text-lg gap-2" 
            disabled={cart.length === 0 || isProcessing}
            onClick={handlePayClick}
          >
            {isProcessing ? <Loader2 className="w-5 h-5 animate-spin" /> : <CreditCard className="w-5 h-5" />} 
            {isProcessing ? "MEMPROSES..." : "BAYAR (F12)"}
          </Button>
        </div>
      </aside>

      {/* MOBILE FLOATING CART BAR */}
      {cart.length > 0 && !mobileCartOpen && (
        <div className="lg:hidden fixed bottom-4 left-4 right-4 bg-primary text-primary-foreground rounded-2xl shadow-2xl z-40 p-4 flex items-center justify-between" onClick={() => setMobileCartOpen(true)}>
          <div className="flex items-center gap-3">
            <div className="bg-primary-foreground/20 w-10 h-10 flex items-center justify-center rounded-xl relative">
              <ShoppingBag className="w-5 h-5" />
              <span className="absolute -top-2 -right-2 bg-destructive text-destructive-foreground text-[10px] font-black w-5 h-5 flex items-center justify-center rounded-full border-2 border-primary">
                {cart.reduce((sum, item) => sum + item.quantity, 0)}
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[10px] font-bold uppercase opacity-80">Total Belanja</span>
              <span className="font-black text-lg leading-tight">Rp {Number(getCartTotal()).toLocaleString('id-ID')}</span>
            </div>
          </div>
          <div className="bg-primary-foreground/20 px-4 py-2 rounded-xl flex items-center gap-2 font-bold text-sm">
            Lihat <ArrowUpRight className="w-4 h-4" />
          </div>
        </div>
      )}

      {/* MOBILE CART BOTTOM SHEET */}
      {mobileCartOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex flex-col bg-background animate-in slide-in-from-bottom-full duration-300">
          <div className="p-4 border-b border-border bg-card flex justify-between items-center sticky top-0 z-10">
            <h2 className="font-black text-xl tracking-tighter uppercase">KERANJANG</h2>
            <Button variant="ghost" size="icon" onClick={() => setMobileCartOpen(false)} className="w-10 h-10 rounded-full">
              <X className="w-6 h-6" />
            </Button>
          </div>
          
          <div className="flex-1 overflow-y-auto bg-muted/20 pb-4">
            {/* Cart Items */}
            <div className="p-4 flex flex-col gap-3">
              {cart.length === 0 ? (
                <div className="py-12 flex flex-col items-center justify-center border-2 border-dashed border-border rounded-xl text-muted-foreground">
                  <ShoppingBag className="w-12 h-12 mb-3 opacity-20" />
                  <span className="font-bold text-sm uppercase">Keranjang Kosong</span>
                </div>
              ) : (
                cart.map(item => (
                  <div key={item.id} className="flex flex-col border border-border bg-card rounded-xl p-4 shadow-sm gap-3">
                    <div className="flex justify-between items-start gap-2">
                      <span className="font-bold text-sm leading-tight flex-1">{item.name}</span>
                      <button onClick={() => removeFromCart(item.id)} className="text-destructive bg-destructive/10 hover:bg-destructive hover:text-destructive-foreground transition-colors p-2 rounded-lg shrink-0 w-10 h-10 flex items-center justify-center" tabIndex={-1} onFocus={(e) => e.target.blur()}>
                        <Trash2 className="w-5 h-5" />
                      </button>
                    </div>
                    <div className="flex justify-between items-end">
                      <div className="flex items-center gap-1 bg-muted p-1 rounded-lg">
                        <button 
                          onClick={() => updateQuantity(item.id, item.quantity - 1)}
                          className="w-10 h-10 flex items-center justify-center bg-background rounded-md shadow-sm font-bold active:scale-95"
                          tabIndex={-1} onFocus={(e) => e.target.blur()}
                        >-</button>
                        <span className="w-10 text-center font-bold text-sm">{item.quantity}</span>
                        <button 
                          onClick={() => updateQuantity(item.id, item.quantity + 1)}
                          className="w-10 h-10 flex items-center justify-center bg-primary text-primary-foreground rounded-md shadow-sm font-bold active:scale-95"
                          tabIndex={-1} onFocus={(e) => e.target.blur()}
                        >+</button>
                      </div>
                      <span className="font-black text-lg tracking-tighter">Rp {Number((item.price || 0) * item.quantity).toLocaleString('id-ID')}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Bottom Fixed Footer */}
          <div className="border-t border-border bg-card p-4 pb-8 flex flex-col gap-3 shadow-[0_-10px_20px_-10px_rgba(0,0,0,0.1)]">
            <div className="flex justify-between items-center mb-1">
              <span className="font-bold uppercase text-muted-foreground text-sm">TOTAL</span>
              <span className="text-3xl font-black tracking-tighter text-primary">
                Rp {Number(getCartTotal() || 0).toLocaleString('id-ID')}
              </span>
            </div>
            
            <div className="flex gap-2">
              <Button variant="outline" className="h-14 flex-1 rounded-xl font-bold" onClick={() => { clearCart(); setMobileCartOpen(false); }}>
                <Trash2 className="w-5 h-5 mr-2" /> BATAL
              </Button>
              <Button variant="secondary" className="h-14 flex-1 rounded-xl font-bold" onClick={printTemporaryBill}>
                <Receipt className="w-5 h-5 mr-2" /> CETAK
              </Button>
            </div>
            
            <Button 
              className="h-16 w-full text-lg gap-2 rounded-xl font-black" 
              disabled={cart.length === 0 || isProcessing}
              onClick={() => { handlePayClick(); setMobileCartOpen(false); }}
            >
              {isProcessing ? <Loader2 className="w-5 h-5 animate-spin" /> : <CreditCard className="w-5 h-5" />} 
              {isProcessing ? "MEMPROSES..." : "BAYAR SEKARANG"}
            </Button>
          </div>
        </div>
      )}

      {/* MODAL PILIH PEMBAYARAN */}
      {pinModalOpen && pendingBuyer && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-canvas w-full max-w-sm rounded-2xl shadow-xl overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="p-6 text-center border-b border-whisper">
              <div className="flex justify-center mb-2">
                {String(pendingBuyer.nis || '').startsWith('KAS-') || (pendingBuyer.nama || '').toLowerCase().startsWith('kas ') ? (
                  <span className="px-3 py-1 bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300 rounded-full text-xs font-bold uppercase tracking-wider">
                    🛡️ Otorisasi Kas Kamar
                  </span>
                ) : (
                  <span className="px-3 py-1 bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 rounded-full text-xs font-bold uppercase tracking-wider">
                    Tabungan Santri
                  </span>
                )}
              </div>
              <h2 className="text-xl font-bold text-ink mb-1">Masukkan PIN 6-Digit</h2>
              <p className="text-sm text-steel font-medium">{pendingBuyer.nama}</p>
              
              <div className="flex justify-center gap-3 my-6">
                {[...Array(6)].map((_, i) => (
                  <div key={i} className={`w-4 h-4 rounded-full ${i < enteredPin.length ? 'bg-blue-600' : 'bg-whisper'}`}></div>
                ))}
              </div>
            </div>
            
            <div className="p-6 bg-slate-50">
              <div className="grid grid-cols-3 gap-3">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
                  <button key={num} onClick={() => handlePinInput(String(num))} className="h-14 rounded-xl bg-white border border-whisper text-xl font-semibold text-ink shadow-sm hover:bg-slate-50 active:scale-95 transition-all">
                    {num}
                  </button>
                ))}
                <button onClick={() => {
                  setPinModalOpen(false);
                  setPendingBuyer(null);
                  setEnteredPin("");
                }} className="h-14 rounded-xl bg-red-50 text-red-600 font-medium hover:bg-red-100 active:scale-95 transition-all">
                  Batal
                </button>
                <button onClick={() => handlePinInput("0")} className="h-14 rounded-xl bg-white border border-whisper text-xl font-semibold text-ink shadow-sm hover:bg-slate-50 active:scale-95 transition-all">
                  0
                </button>
                <button onClick={() => setEnteredPin(prev => prev.slice(0, -1))} className="h-14 rounded-xl bg-amber-50 text-amber-600 font-medium hover:bg-amber-100 active:scale-95 transition-all flex items-center justify-center">
                  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m21 4-14 8 14 8V4Z"/><path d="M7 12h14"/></svg>
                </button>
              </div>
              
              <button 
                onClick={verifyPinLocal} 
                disabled={enteredPin.length < 4}
                className={`w-full mt-4 h-12 rounded-xl font-bold flex items-center justify-center transition-all ${enteredPin.length >= 4 ? 'bg-blue-600 text-white shadow-md hover:bg-blue-700' : 'bg-whisper text-steel cursor-not-allowed'}`}
              >
                KONFIRMASI
              </button>
            </div>
          </div>
        </div>
      )}

      {paymentModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4 print:hidden">
          <div className="bg-card border-4 border-border w-full max-w-md flex flex-col shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] dark:shadow-[8px_8px_0px_0px_rgba(255,255,255,1)] relative max-h-[90vh] overflow-y-auto">
            <button 
              onClick={() => {
                setPaymentModalOpen(false);
                if (pollingRef.current) clearInterval(pollingRef.current);
              }}
              className="absolute top-4 right-4 text-muted-foreground hover:text-foreground"
            >
              <X className="w-6 h-6" />
            </button>
            <div className="p-6 border-b-4 border-border text-center">
              <h2 className="text-2xl font-black uppercase tracking-tighter mb-2">PILIH PEMBAYARAN</h2>
              <div className="text-4xl font-black tracking-tighter text-primary">
                Rp {Number(getCartTotal() || 0).toLocaleString('id-ID')}
              </div>
            </div>
            
            <div className="p-6 flex flex-col gap-4">
              {pakasirData.step === 'CHOOSE_METHOD' && (
                <>
                  <Button 
                    className="h-16 text-lg font-bold flex justify-between px-6" 
                    variant="outline"
                    onClick={() => { setPaymentMethod('Tunai'); setPakasirData({ ...pakasirData, step: 'CASH_INPUT' }); }}
                  >
                    <span>BAYAR TUNAI</span>
                    <CreditCard className="w-6 h-6" />
                  </Button>
                  <Button 
                    className="h-16 text-lg font-bold flex justify-between px-6 bg-green-600 hover:bg-green-700 text-white border-green-800" 
                    onClick={() => { setPaymentMethod('Tabungan'); setPakasirData({ ...pakasirData, step: 'SCAN_TABUNGAN' }); }}
                  >
                    <span>BAYAR PAKAI TABUNGAN</span>
                    <Receipt className="w-6 h-6" />
                  </Button>
                  <Button 
                    className="h-16 text-lg font-bold flex justify-between px-6 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl shadow-sm border border-emerald-700" 
                    onClick={() => { setPaymentMethod('qris'); generatePakasir('qris'); }}
                    disabled={pakasirData.loading}
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-8 rounded-lg bg-white p-1 flex items-center justify-center shrink-0 shadow-xs">
                        <img src={getBankLogo('qris')} alt="QRIS" className="w-full h-full object-contain" />
                      </div>
                      <div className="flex flex-col text-left">
                        <span className="text-base font-bold leading-tight">BAYAR QRIS</span>
                        <span className="text-[10px] font-medium text-emerald-100">BCA, Mandiri, BRI, BNI, GoPay, OVO, ShopeePay</span>
                      </div>
                    </div>
                    <QrCode className="w-6 h-6 text-emerald-200" />
                  </Button>
                  <Button 
                    className="h-16 text-lg font-bold flex justify-between px-6 bg-blue-600 hover:bg-blue-700 text-white rounded-xl shadow-sm" 
                    onClick={() => { setPaymentMethod('VA'); setPakasirData({ ...pakasirData, step: 'CHOOSE_VA' }); }}
                    disabled={pakasirData.loading}
                  >
                    <span>VIRTUAL ACCOUNT BANK</span>
                    <CreditCard className="w-6 h-6" />
                  </Button>
                </>
              )}

              {pakasirData.step === 'CHOOSE_VA' && (
                <div className="flex flex-col gap-2.5 max-h-[28rem] overflow-y-auto pr-1">
                  <div className="flex items-center justify-between mb-1 border-b border-border pb-2">
                    <div>
                      <h3 className="font-bold text-base text-foreground">Pilih Bank Virtual Account</h3>
                      <p className="text-xs text-muted-foreground">Verifikasi pembayaran otomatis 24 jam (WijayaPay)</p>
                    </div>
                    <Button variant="ghost" size="sm" onClick={() => setPakasirData({ ...pakasirData, step: 'CHOOSE_METHOD' })}>Kembali</Button>
                  </div>
                  
                  {VA_CHANNELS.map((bank) => (
                    <button 
                      key={bank.id}
                      type="button"
                      className="w-full flex items-center justify-between p-3.5 border border-border rounded-xl hover:bg-accent/10 hover:border-blue-500 transition-all text-left bg-card shadow-xs group"
                      onClick={() => {
                        setPaymentMethod(bank.id);
                        generatePakasir(bank.id);
                      }}
                      disabled={pakasirData.loading}
                    >
                      <div className="flex items-center gap-3.5">
                        <div className="w-12 h-10 rounded-lg bg-white border border-slate-200 p-1 flex items-center justify-center shrink-0 shadow-xs">
                          <img src={getBankLogo(bank.id)} alt={bank.name} className="w-full h-full object-contain" />
                        </div>
                        <div>
                          <span className="font-bold text-foreground text-sm block group-hover:text-blue-600 transition-colors">{bank.name}</span>
                          <span className="text-[11px] text-muted-foreground">{bank.id.includes('alfa') || bank.id.includes('indo') ? 'Gerai Kasir Retail Otomatis' : 'Virtual Account Otomatis'}</span>
                        </div>
                      </div>
                      <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:text-blue-600 group-hover:translate-x-0.5 transition-all" />
                    </button>
                  ))}
                </div>
              )}

              {pakasirData.step === 'ERROR' && (
                <div className="flex flex-col items-center gap-3 text-center p-4 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 rounded-2xl animate-fade-in-up">
                  <div className="w-12 h-12 bg-red-100 dark:bg-red-900/50 text-red-600 rounded-full flex items-center justify-center">
                    <X className="w-6 h-6" />
                  </div>
                  <h4 className="font-bold text-red-800 dark:text-red-300 text-base">Gagal Memproses Transaksi</h4>
                  <p className="text-xs text-red-700 dark:text-red-400 max-w-sm leading-relaxed">
                    {pakasirData.errorMessage || "Terjadi kesalahan saat memanggil gateway WijayaPay."}
                  </p>
                  {pakasirData.errorMessage?.includes('whitelist') && (
                    <div className="p-3 bg-white dark:bg-card rounded-xl border border-red-200 dark:border-red-900 text-left text-xs text-slate-700 dark:text-slate-300 w-full">
                      <p className="font-bold text-slate-900 dark:text-foreground mb-1">💡 Solusi IP Whitelist WijayaPay:</p>
                      <ol className="list-decimal pl-4 space-y-1 text-slate-600 dark:text-muted-foreground">
                        <li>Buka <b>Pengaturan &gt; Credential</b> di <a href="https://app.wijayapay.com/pengaturan/credential" target="_blank" rel="noreferrer" className="text-blue-600 underline font-semibold">app.wijayapay.com</a></li>
                        <li>Klik <b>Edit Credential</b></li>
                        <li>Di kolom <b>Whitelist IP</b>, isi tanda bintang (<b>*</b>) atau masukkan: <code className="bg-slate-100 dark:bg-muted px-1 py-0.5 rounded font-mono font-bold text-red-600">{pakasirData.detectedIp || '54.80.15.216, 54.226.62.196, 182.10.161.222'}</code></li>
                        <li>Klik <b>Simpan</b>, lalu coba lagi.</li>
                      </ol>
                    </div>
                  )}
                  <Button variant="outline" className="w-full font-bold mt-2" onClick={() => setPakasirData({ ...pakasirData, step: 'CHOOSE_METHOD' })}>
                    KEMBALI KE PILIHAN PEMBAYARAN
                  </Button>
                </div>
              )}

              {pakasirData.step === 'LOADING' && (
                <div className="flex flex-col items-center justify-center py-12">
                  <div className="w-10 h-10 border-4 border-slate-200 border-t-primary rounded-full animate-spin mb-4" />
                  <p className="font-bold text-foreground text-sm uppercase tracking-wider">Menyiapkan Pembayaran...</p>
                  <p className="text-xs text-muted-foreground mt-1">Menghubungi gateway perbankan WijayaPay</p>
                </div>
              )}

              {pakasirData.step === 'SCAN_TABUNGAN' && (
                <div className="flex flex-col gap-4">
                  <p className="font-bold uppercase tracking-widest text-center">SCAN RFID</p>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Input 
                        type="text"
                        style={{ WebkitTextSecurity: 'disc' } as any}
                        autoComplete="off"
                        placeholder="Scan RFID..." 
                        className="font-mono uppercase text-sm pr-10 h-14 rounded-xl" 
                        value={buyerId}
                        onChange={(e) => setBuyerId(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.currentTarget.blur();
                            checkSantri();
                          }
                        }}
                        autoFocus
                      />
                      <Button 
                        variant="ghost" 
                        size="icon" 
                        className="absolute right-1 top-1/2 -translate-y-1/2 h-12 w-12 text-muted-foreground hover:text-primary rounded-lg"
                        onClick={() => setScannerOpen({ isOpen: true, target: 'santri' })}
                      >
                        <Camera className="w-6 h-6" />
                      </Button>
                    </div>
                    <Button variant={buyerId ? "default" : "outline"} className="h-14 px-6 rounded-xl font-bold" onClick={() => checkSantri()}>
                      CEK
                    </Button>
                  </div>

                  {buyerData ? (
                    <div className={`p-4 rounded-xl border-2 font-mono ${(buyerData.saldo >= getCartTotal() && (buyerData.sisaLimit === null || buyerData.sisaLimit === undefined || buyerData.sisaLimit >= getCartTotal())) ? 'bg-green-100 text-green-800 border-green-500 dark:bg-green-900/30 dark:text-green-400' : 'bg-red-100 text-red-800 border-red-500 dark:bg-red-900/30 dark:text-red-400'}`}>
                      <p className="text-sm uppercase font-bold">{buyerData.nama}</p>
                      <p className="text-xl font-black mt-1">Saldo: Rp {buyerData.saldo.toLocaleString('id-ID')}</p>
                      {buyerData.sisaLimit !== null && buyerData.sisaLimit !== undefined && (
                        <p className="text-sm font-bold mt-1 text-slate-600">Sisa Limit ({buyerData.periodeLabel || 'Hari Ini'}): Rp {(buyerData.sisaLimit > 0 ? buyerData.sisaLimit : 0).toLocaleString('id-ID')}</p>
                      )}
                      {buyerData.saldo < getCartTotal() && (
                        <p className="text-sm mt-2 font-bold text-red-600">SALDO TIDAK MENCUKUPI!</p>
                      )}
                      {(buyerData.sisaLimit !== null && buyerData.sisaLimit !== undefined && buyerData.sisaLimit <= 0) ? (
                        <p className="text-sm mt-2 font-black text-red-600 bg-red-200/60 dark:bg-red-950/60 p-2 rounded-lg">
                          LIMIT {buyerData.periodeLabel ? buyerData.periodeLabel.toUpperCase() : 'HARI INI'} TELAH HABIS (Rp 0)!
                        </p>
                      ) : (buyerData.sisaLimit !== null && buyerData.sisaLimit !== undefined && buyerData.sisaLimit < getCartTotal()) && (
                        <p className="text-sm mt-2 font-bold text-red-600">MELEBIHI SISA LIMIT TABUNGAN ({buyerData.periodeLabel ? buyerData.periodeLabel.toUpperCase() : 'HARI INI'})!</p>
                      )}
                    </div>
                  ) : (
                    <div className="border-4 border-dashed border-muted p-8 flex flex-col items-center text-center w-full justify-center opacity-50 mt-4 rounded-xl">
                      <CreditCard className="w-16 h-16 text-muted-foreground mb-4 opacity-50" />
                      <p className="text-xl font-black text-muted-foreground uppercase tracking-tighter">MENUNGGU SCAN</p>
                      <p className="text-sm font-mono text-muted-foreground mt-2">
                        Silakan scan RFID santri
                      </p>
                    </div>
                  )}

                  <Button 
                    className="h-16 text-xl font-bold bg-green-600 hover:bg-green-700 text-white mt-2"
                    disabled={!buyerData || buyerData.saldo < getCartTotal() || (buyerData.sisaLimit !== null && buyerData.sisaLimit !== undefined && buyerData.sisaLimit < getCartTotal()) || isProcessing}
                    onClick={() => {
                      processCheckout('Tabungan');
                      setPaymentModalOpen(false);
                    }}
                  >
                    {isProcessing ? "MEMPROSES..." : "KONFIRMASI POTONG SALDO"}
                  </Button>
                  <Button variant="ghost" onClick={() => setPakasirData({ ...pakasirData, step: 'CHOOSE_METHOD' })}>
                    KEMBALI
                  </Button>
                </div>
              )}

              {pakasirData.step === 'CASH_INPUT' && (
                <div className="flex flex-col gap-4">
                  <div className="flex gap-2 mb-2">
                    <Button variant="outline" className="flex-1 font-mono text-xs" onClick={() => setCashAmount(getCartTotal().toString())}>PAS</Button>
                    <Button variant="outline" className="flex-1 font-mono text-xs" onClick={() => setCashAmount("20000")}>20K</Button>
                    <Button variant="outline" className="flex-1 font-mono text-xs" onClick={() => setCashAmount("50000")}>50K</Button>
                    <Button variant="outline" className="flex-1 font-mono text-xs" onClick={() => setCashAmount("100000")}>100K</Button>
                  </div>
                  <Input 
                    type="number" 
                    value={cashAmount} 
                    onChange={(e) => setCashAmount(e.target.value)} 
                    placeholder="Uang yang diterima..."
                    className="h-16 text-2xl font-black text-center font-mono"
                    autoFocus
                  />
                  {Number(cashAmount) >= getCartTotal() ? (
                    <div className="p-4 bg-green-100 text-green-800 text-center rounded-lg border-2 border-green-500 mb-2 font-mono dark:bg-green-900/30 dark:text-green-400 dark:border-green-800">
                      <p className="text-sm uppercase font-bold">KEMBALIAN</p>
                      <p className="text-3xl font-black tracking-tighter">Rp {(Number(cashAmount) - getCartTotal()).toLocaleString('id-ID')}</p>
                    </div>
                  ) : (
                    cashAmount !== "" && (
                      <div className="p-4 bg-red-100 text-red-800 text-center rounded-lg border-2 border-red-500 mb-2 font-mono dark:bg-red-900/30 dark:text-red-400 dark:border-red-800">
                        <p className="text-sm uppercase font-bold">UANG KURANG</p>
                      </div>
                    )
                  )}
                  <Button 
                    className="h-16 text-xl font-bold bg-green-600 hover:bg-green-700 text-white"
                    disabled={Number(cashAmount) < getCartTotal() || isProcessing}
                    onClick={() => {
                      setChangeAmount(Number(cashAmount) - getCartTotal());
                      processCheckout('Tunai');
                      setPaymentModalOpen(false);
                    }}
                  >
                    {isProcessing ? "MEMPROSES..." : "SELESAIKAN"}
                  </Button>
                  <Button variant="ghost" onClick={() => setPakasirData({ ...pakasirData, step: 'CHOOSE_METHOD' })}>
                    KEMBALI
                  </Button>
                </div>
              )}

              {pakasirData.step === 'SHOW_QR' && (
                <div className="flex flex-col items-center gap-4 text-center">
                  <p className="font-bold uppercase tracking-widest">{paymentMethod} GENERATED</p>
                  
                  {pakasirTimeLeft > 0 ? (
                    <>
                      <p className="text-sm font-bold text-red-600 mb-1">
                        Selesaikan pembayaran sebelum waktu habis: {Math.floor(pakasirTimeLeft / 60)}:{(pakasirTimeLeft % 60).toString().padStart(2, '0')}
                      </p>
                      <p className="text-xs font-bold text-red-600 text-center px-4 mb-4">
                        ⚠️ Mohon JANGAN tutup halaman ini atau keluar dari aplikasi sebelum pembayaran selesai.
                      </p>
                      
                      {/* Rincian Total Bayar QRIS (Aktual dari WijayaPay) */}
                      <div className="w-full bg-slate-50 border border-slate-200 rounded-xl p-3 mb-3 text-left text-xs divide-y divide-slate-100">
                        <div className="flex justify-between py-1"><span className="text-slate-500">Nominal Belanja</span><span className="font-semibold text-slate-800">Rp {getCartTotal().toLocaleString("id-ID")}</span></div>
                        <div className="flex justify-between py-1"><span className="text-slate-500">Biaya Admin QRIS</span><span className="font-semibold text-slate-800">Rp {Number(pakasirData.adminFee ?? 0).toLocaleString("id-ID")}</span></div>
                        <div className="flex justify-between py-1 pt-1.5"><span className="font-bold text-slate-900">Total Bayar</span><span className="font-bold text-blue-700 text-sm">Rp {Number(pakasirData.totalAmount || (getCartTotal() + Number(pakasirData.adminFee ?? 0))).toLocaleString("id-ID")}</span></div>
                      </div>

                      {pakasirData.qrString ? (
                        <div className="flex flex-col items-center">
                          <div className="p-4 bg-white rounded-lg border-4 border-border relative mb-4">
                            <QRCodeSVG value={pakasirData.qrString} size={200} id="qris-svg" />
                            {pakasirData.isSandbox && (
                              <div className="absolute inset-0 flex items-center justify-center bg-white/80 font-bold text-red-600 text-xl rotate-[-20deg] border-4 border-red-600">
                                SANDBOX MODE
                              </div>
                            )}
                          </div>
                          <Button variant="outline" className="mb-4" onClick={() => {
                            const svg = document.getElementById('qris-svg');
                            if (svg) {
                              const svgData = new XMLSerializer().serializeToString(svg);
                              const canvas = document.createElement("canvas");
                              const ctx = canvas.getContext("2d");
                              const img = new Image();
                              img.onload = () => {
                                canvas.width = img.width;
                                canvas.height = img.height;
                                ctx?.drawImage(img, 0, 0);
                                const a = document.createElement("a");
                                a.download = "QRIS.png";
                                a.href = canvas.toDataURL("image/png");
                                a.click();
                              };
                              img.src = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svgData)));
                            }
                          }}>
                            <Download className="w-4 h-4 mr-2" /> Download QRIS
                          </Button>
                        </div>
                      ) : pakasirData.url ? (
                        <a href={pakasirData.url} target="_blank" className="text-blue-500 underline font-bold" rel="noreferrer">
                          Buka Halaman Pembayaran
                        </a>
                      ) : null}
                      
                      <p className="text-sm text-muted-foreground animate-pulse flex items-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" /> Menunggu Pembayaran...
                      </p>
                    </>
                  ) : (
                    <p className="text-base font-bold text-red-600 mb-4">Waktu Pembayaran Habis!</p>
                  )}

                  

                  

                  <Button variant="outline" className="w-full font-bold uppercase tracking-widest mt-2" onClick={() => { if(pollingRef.current) clearInterval(pollingRef.current); setPakasirData({ ...pakasirData, step: 'CHOOSE_METHOD' }); }}>
                    BATAL / KEMBALI
                  </Button>
                </div>
              )}

              {pakasirData.step === 'SHOW_VA' && (
                <div className="flex flex-col items-center gap-4 text-center">
                  <h3 className="text-xl font-bold text-ink">Transfer Virtual Account</h3>
                  
                  {/* Tabel Rincian Pembayaran (Persis PortalNative) */}
                  <div className="w-full bg-white border border-slate-200 rounded-xl overflow-hidden shadow-sm text-sm text-left">
                    <div className="bg-slate-50 p-3 border-b border-slate-200 text-center font-bold text-slate-800">
                      Halaman Pembayaran
                    </div>
                    <div className="divide-y divide-slate-100">
                      <div className="flex">
                        <div className="w-1/3 p-3 bg-slate-50/70 border-r border-slate-200 text-slate-500 font-medium text-xs">Order Id</div>
                        <div className="w-2/3 p-3 text-slate-800 font-mono text-xs flex items-center">{pakasirData.orderId}</div>
                      </div>
                      <div className="flex">
                        <div className="w-1/3 p-3 bg-slate-50/70 border-r border-slate-200 text-slate-500 font-medium text-xs">Nominal</div>
                        <div className="w-2/3 p-3 text-slate-800 font-semibold text-xs">Rp {getCartTotal().toLocaleString("id-ID")}</div>
                      </div>
                      <div className="flex">
                        <div className="w-1/3 p-3 bg-slate-50/70 border-r border-slate-200 text-slate-500 font-medium text-xs">Metode</div>
                        <div className="w-2/3 p-3 text-slate-800 font-semibold text-xs uppercase">{getBankDisplayName(paymentMethod)}</div>
                      </div>
                      <div className="flex">
                        <div className="w-1/3 p-3 bg-slate-50/70 border-r border-slate-200 text-slate-500 font-medium text-xs">Biaya Admin</div>
                        <div className="w-2/3 p-3 text-slate-800 font-semibold text-xs">
                          Rp {Number(pakasirData.adminFee ?? 0).toLocaleString("id-ID")}
                        </div>
                      </div>
                      <div className="flex">
                        <div className="w-1/3 p-3 bg-slate-50/70 border-r border-slate-200 text-slate-500 font-medium text-xs">Biaya Aplikasi</div>
                        <div className="w-2/3 p-3 text-slate-800 font-semibold text-xs">Rp 0</div>
                      </div>
                      <div className="flex bg-slate-50/40">
                        <div className="w-1/3 p-3 bg-slate-50 border-r border-slate-200 text-slate-900 font-bold text-sm">Total Bayar</div>
                        <div className="w-2/3 p-3 text-blue-700 font-bold text-base">
                          Rp {Number(pakasirData.totalAmount || (getCartTotal() + Number(pakasirData.adminFee ?? 0))).toLocaleString("id-ID")}
                        </div>
                      </div>
                    </div>
                  </div>

                  {pakasirTimeLeft > 0 ? (
                    <>
                      <p className="text-sm text-slate-500">
                        Bayar sebelum batas waktu: <span className="font-bold text-red-600">{Math.floor(pakasirTimeLeft / 60)}:{(pakasirTimeLeft % 60).toString().padStart(2, '0')}</span>
                      </p>
                      <p className="text-xs font-bold text-red-600 text-center px-4">
                        ⚠️ Mohon JANGAN tutup halaman ini atau keluar dari aplikasi sebelum pembayaran selesai.
                      </p>

                      {pakasirData.qrString ? (() => {
                        const isRetail = (paymentMethod || '').includes('alfa') || (paymentMethod || '').includes('indo');
                        const retailName = (paymentMethod || '').includes('alfa') ? 'Alfamart' : 'Indomaret';
                        return (
                          <div className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-6 flex flex-col items-center">
                            <div className="w-20 h-12 rounded-xl bg-white border border-slate-200 p-1.5 flex items-center justify-center mb-2 shadow-xs">
                              <img src={getBankLogo(paymentMethod) || getBankLogo('bri_va')} alt="Logo" className="w-full h-full object-contain" />
                            </div>
                            <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-1">{isRetail ? `KODE PEMBAYARAN ${retailName.toUpperCase()}` : getBankDisplayName(paymentMethod)}</p>
                            <div className="text-3xl font-mono font-bold text-slate-900 tracking-wider break-all mb-3">{pakasirData.qrString}</div>
                            
                            <Button variant="secondary" className="px-6 rounded-full font-bold text-xs mb-3" onClick={() => {
                                navigator.clipboard.writeText(pakasirData.qrString || '');
                                toast.success(isRetail ? "Kode pembayaran disalin" : "Nomor VA disalin");
                            }}>
                              <Copy className="w-4 h-4 mr-2" /> {isRetail ? 'Salin Kode Pembayaran' : 'Salin VA'}
                            </Button>

                            {isRetail ? (
                              <div className="w-full text-left bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 leading-relaxed mt-1">
                                <p className="font-bold mb-1">🏪 Petunjuk Pembayaran Kasir {retailName}:</p>
                                <ol className="list-decimal list-inside space-y-1 text-[11px] text-amber-800">
                                  <li>Kunjungi gerai <b>{retailName}</b> terdekat.</li>
                                  <li>Beri tahu kasir: <i>"Mau bayar tagihan merchant <b>LINKITA</b>"</i>.</li>
                                  <li>Tunjukkan / sebutkan <b>Kode Pembayaran</b> di atas ke kasir.</li>
                                  <li>Kasir akan menginput kode, bayar sesuai total dan simpan struknya.</li>
                                </ol>
                              </div>
                            ) : (() => {
                              const m = String(paymentMethod || '').toLowerCase();
                              const apiLines = String(pakasirData.instructions || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
                              const defaultSteps = m.includes('bca') ? [
                                'Buka aplikasi BCA mobile (m-BCA) atau myBCA.',
                                'Pilih menu m-Transfer → BCA Virtual Account.',
                                'Masukkan Nomor Virtual Account di atas lalu klik Send.',
                                'Periksa nominal tagihan yang muncul, lalu masukkan PIN BCA.',
                                'Catatan: VA BCA khusus pembayaran dari sesama BCA (m-BCA / myBCA / KlikBCA / ATM BCA).'
                              ] : m.includes('bri') ? [
                                'Buka aplikasi BRImo lalu pilih menu BRIVA.',
                                'Klik Pembayaran Baru dan masukkan Nomor VA di atas.',
                                'Periksa detail tagihan lalu konfirmasi dengan PIN BRImo.',
                                'Bisa juga dibayar dari bank lain / e-wallet (transfer ke Bank BRI dengan nomor VA di atas).'
                              ] : m.includes('bni') ? [
                                'Buka BNI Mobile Banking / wondr by BNI.',
                                'Pilih menu Transfer → Virtual Account Billing.',
                                'Masukkan Nomor VA di atas, cek nominal, lalu masukkan password transaksi.'
                              ] : (m.includes('bsi') || m.includes('bsm')) ? [
                                'Buka BSI Mobile / BYOND by BSI.',
                                'Pilih menu Bayar → Virtual Account / Institusi (kode 1062 jika diminta).',
                                'Masukkan Nomor VA di atas, cek nominal, lalu masukkan PIN BSI.'
                              ] : m.includes('mandiri') ? [
                                'Buka aplikasi Livin\' by Mandiri.',
                                'Pilih menu Bayar → Multipayment / Virtual Account.',
                                'Masukkan Nomor VA di atas, cek nominal, lalu masukkan PIN Livin\'.'
                              ] : m.includes('permata') ? [
                                'Buka PermataME / Mobile Banking bank lain / e-wallet.',
                                'Pilih Transfer ke Bank Permata atau menu Virtual Account.',
                                'Masukkan Nomor VA di atas, pastikan nominal sesuai, lalu konfirmasi.'
                              ] : [
                                `Buka Mobile Banking ${getBankDisplayName(paymentMethod)} atau aplikasi bank/e-wallet Anda.`,
                                'Pilih menu Transfer / Pembayaran Virtual Account.',
                                'Masukkan Nomor Virtual Account di atas.',
                                'Periksa detail & nominal pembayaran lalu konfirmasi dengan PIN.'
                              ];
                              const steps = apiLines.length > 0 ? apiLines : defaultSteps;
                              return (
                                <div className="w-full text-left bg-blue-50/80 border border-blue-200 rounded-xl p-3 text-xs text-slate-800 leading-relaxed mt-1">
                                  <p className="font-bold text-blue-900 mb-1.5">📋 Cara Pembayaran {getBankDisplayName(paymentMethod)}:</p>
                                  <ol className="space-y-1 text-[11px] text-slate-700 list-decimal list-inside">
                                    {steps.map((step, idx) => (
                                      <li key={idx}>{step.replace(/^\d+[\.\)]\s*/, '')}</li>
                                    ))}
                                  </ol>
                                </div>
                              );
                            })()}
                          </div>
                        );
                      })() : (
                        <div className="w-full bg-amber-50 border border-amber-200 rounded-2xl p-4 text-center">
                          <p className="text-xs font-bold text-amber-900 mb-1">Kode Pembayaran Sedang Diproses Gateway</p>
                          <p className="text-[11px] text-amber-700">Jika kode belum tampil, silakan klik tombol di bawah untuk memilih metode kembali.</p>
                        </div>
                      )}

                      <div className="w-full p-4 bg-blue-50/60 rounded-2xl flex justify-between items-center border border-blue-100">
                        <div className="text-left">
                          <p className="text-xs text-blue-600 font-medium">Total Pembayaran</p>
                          <p className="text-xl font-extrabold text-blue-950">Rp {Number(pakasirData.totalAmount || (getCartTotal() + Number(pakasirData.adminFee ?? 0))).toLocaleString("id-ID")}</p>
                        </div>
                        <div className="flex items-center gap-2 text-xs font-bold text-blue-600">
                          <Loader2 className="w-4 h-4 animate-spin" /> Menunggu Transfer...
                        </div>
                      </div>
                    </>
                  ) : (
                    <p className="text-base font-bold text-red-600 mb-4">Waktu Pembayaran Habis!</p>
                  )}

                  <Button variant="outline" className="w-full font-bold uppercase tracking-widest mt-2" onClick={() => { if(pollingRef.current) clearInterval(pollingRef.current); setPakasirData({ ...pakasirData, step: 'CHOOSE_METHOD' }); }}>
                    BATAL / PILIH METODE LAIN
                  </Button>
                </div>
              )}

              {pakasirData.step === 'PAID' && (
                <div className="flex flex-col items-center gap-4 text-center text-green-600 py-8">
                  <CheckCircle2 className="w-20 h-20" />
                  <h3 className="text-2xl font-black uppercase tracking-tighter">LUNAS!</h3>
                  <p className="text-muted-foreground text-black dark:text-white">Memproses struk...</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL TRANSAKSI BERHASIL & STRUK */}
      {lastTransaction && (
        <>
        <style dangerouslySetInnerHTML={{__html: `
          @media print {
            @page {
              size: 58mm auto;
              margin: 0;
            }
          }
        `}} />
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-2 sm:p-4 print:p-0 print:bg-white print:block">
          
          {/* Kontainer Modal di layar (Sembunyi saat diprint) */}
          <div className="bg-card border-4 border-border w-[95%] sm:w-full max-w-sm max-h-[90vh] flex flex-col shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] dark:shadow-[8px_8px_0px_0px_rgba(255,255,255,1)] print:hidden">
            <div className="bg-primary text-primary-foreground p-4 text-center border-b-4 border-border">
              <h2 className="text-xl font-black uppercase tracking-tighter">TRANSAKSI BERHASIL</h2>
              <p className="font-mono text-sm opacity-90 font-bold">Kembalian: Rp {changeAmount.toLocaleString('id-ID')}</p>
            </div>
            
            {/* Preview Struk di layar */}
            <div className="p-4 sm:p-6 bg-white text-black flex justify-center border-b-4 border-border overflow-y-auto" style={{ maxHeight: 'calc(90vh - 200px)' }}>
              {/* === KONTEN STRUK THERMAL (Digunakan untuk Preview dan Print) === */}
              <div id="struk-thermal" className="font-mono text-xs w-full max-w-[58mm] mx-auto">
                <div className="text-center border-b border-dashed border-black pb-2 mb-2">
                  <h1 className="font-bold text-base uppercase">{user?.warungName || "KANTIN PONDOK"}</h1>
                  <p className="text-[10px]">Pondok Pesantren</p>
                  <p className="text-[10px]">================================</p>
                </div>
                
                <div className="text-[10px] mb-2 flex justify-between">
                  <div>
                    <p>Trx: {lastTransaction.trxId}</p>
                    <p>{lastTransaction.waktu}</p>
                  </div>
                  <div className="text-right">
                    <p>Kasir: Admin</p>
                  </div>
                </div>

                <div className="border-b border-dashed border-black pb-2 mb-2">
                  {lastTransaction.items.map((item: any, idx: number) => (
                    <div key={idx} className="mb-1">
                      <p className="font-bold">{item.name}</p>
                      <div className="flex justify-between pl-2">
                        <span>{item.quantity} x {Number(item.price || 0).toLocaleString('id-ID')}</span>
                        <span>{Number((item.quantity || 1) * (item.price || 0)).toLocaleString('id-ID')}</span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex justify-between font-bold text-sm mb-1">
                  <span>TOTAL</span>
                  <span>Rp {Number(lastTransaction.total || 0).toLocaleString('id-ID')}</span>
                </div>
                {lastTransaction.method === 'Tunai' && (
                  <>
                    <div className="flex justify-between font-mono text-[10px]">
                      <span>DITERIMA</span>
                      <span>Rp {(Number(lastTransaction.total || 0) + changeAmount).toLocaleString('id-ID')}</span>
                    </div>
                    <div className="flex justify-between font-mono text-[10px] mb-4">
                      <span>KEMBALI</span>
                      <span>Rp {changeAmount.toLocaleString('id-ID')}</span>
                    </div>
                  </>
                )}

                <div className="text-center text-[10px] mt-4">
                  <p>Terima kasih atas kunjungannya!</p>
                  <p>Barang yang sudah dibeli tidak</p>
                  <p>dapat ditukar/dikembalikan.</p>
                  <p className="mt-2">- SALAPP POS -</p>
                </div>
              </div>
            </div>

            {/* Tombol Aksi */}
            <div className="p-4 flex flex-col gap-2">
              <Button onClick={() => window.print()} className="w-full h-12 gap-2 text-base font-bold">
                <Receipt className="w-5 h-5" /> CETAK STRUK
              </Button>
              <Button onClick={() => setLastTransaction(null)} variant="outline" className="w-full h-12 text-base font-bold">
                SELESAI TRANSAKSI
              </Button>
            </div>
          </div>

          {/* Versi Cetak Khusus (Hanya muncul saat diprint, menyembunyikan modal hitamnya) */}
          <div className="hidden print:block fixed inset-0 bg-white text-black p-0 m-0 z-[100] font-mono text-xs w-full max-w-[58mm] mx-auto">
            <div className="text-center border-b border-dashed border-black pb-2 mb-2">
              <h1 className="font-bold text-base uppercase">{user?.warungName || "KANTIN PONDOK"}</h1>
              <p className="text-[10px]">Pondok Pesantren</p>
              <p className="text-[10px]">================================</p>
            </div>
            
            <div className="text-[10px] mb-2 flex justify-between">
              <div>
                <p>Trx: {lastTransaction.trxId}</p>
                <p>{lastTransaction.waktu}</p>
              </div>
              <div className="text-right">
                <p>Kasir: Admin</p>
              </div>
            </div>

            <div className="border-b border-dashed border-black pb-2 mb-2">
              {lastTransaction.items.map((item: any, idx: number) => (
                <div key={idx} className="mb-1">
                  <p className="font-bold">{item.name}</p>
                  <div className="flex justify-between pl-2">
                    <span>{item.quantity} x {Number(item.price || 0).toLocaleString('id-ID')}</span>
                    <span>{Number((item.quantity || 1) * (item.price || 0)).toLocaleString('id-ID')}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-between font-bold text-sm mb-1">
              <span>TOTAL</span>
              <span>Rp {Number(lastTransaction.total || 0).toLocaleString('id-ID')}</span>
            </div>
            {lastTransaction.method === 'Tunai' && (
              <>
                <div className="flex justify-between font-mono text-[10px]">
                  <span>DITERIMA</span>
                  <span>Rp {(Number(lastTransaction.total || 0) + changeAmount).toLocaleString('id-ID')}</span>
                </div>
                <div className="flex justify-between font-mono text-[10px] mb-4">
                  <span>KEMBALI</span>
                  <span>Rp {changeAmount.toLocaleString('id-ID')}</span>
                </div>
              </>
            )}

            <div className="text-center text-[10px] mt-4">
              <p>Terima kasih atas kunjungannya!</p>
              <p>Barang yang sudah dibeli tidak</p>
              <p>dapat ditukar/dikembalikan.</p>
              <p className="mt-2">- SALAPP POS -</p>
            </div>
          </div>
        </div>
        </>
      )}

      {/* MODAL BILL SEMENTARA */}
      {showTempPrint && (
        <>
        <style dangerouslySetInnerHTML={{__html: `
          @media print {
            @page {
              size: 58mm auto;
              margin: 0;
            }
          }
        `}} />
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-2 sm:p-4 print:p-0 print:bg-white print:block">
          
          {/* Kontainer Modal di layar (Sembunyi saat diprint) */}
          <div className="bg-card border-4 border-border w-full max-w-sm flex flex-col shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] dark:shadow-[8px_8px_0px_0px_rgba(255,255,255,1)] print:hidden">
            <div className="bg-secondary text-secondary-foreground p-4 text-center border-b-4 border-border relative">
              <button 
                onClick={() => setShowTempPrint(false)}
                className="absolute top-2 right-2 text-secondary-foreground hover:opacity-70"
              >
                <X className="w-5 h-5" />
              </button>
              <h2 className="text-xl font-black uppercase tracking-tighter">BILL SEMENTARA</h2>
            </div>
            
            {/* Preview Struk di layar */}
            <div className="p-6 bg-white text-black flex justify-center border-b-4 border-border max-h-[50vh] overflow-y-auto">
              <div className="font-mono text-xs w-[58mm] mx-auto">
                <div className="text-center border-b border-dashed border-black pb-2 mb-2">
                  <h1 className="font-bold text-base uppercase">{user?.warungName || "KANTIN PONDOK"}</h1>
                  <p className="text-[10px]">BILL SEMENTARA</p>
                  <p className="text-[10px]">================================</p>
                </div>
                
                <div className="border-b border-dashed border-black pb-2 mb-2">
                  {cart.map((item: any, idx: number) => (
                    <div key={idx} className="mb-1">
                      <p className="font-bold">{item.name}</p>
                      <div className="flex justify-between pl-2">
                        <span>{item.quantity} x {Number(item.price || 0).toLocaleString('id-ID')}</span>
                        <span>{Number((item.quantity || 1) * (item.price || 0)).toLocaleString('id-ID')}</span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex justify-between font-bold text-sm mb-4">
                  <span>TOTAL SEMENTARA</span>
                  <span>Rp {Number(getCartTotal() || 0).toLocaleString('id-ID')}</span>
                </div>

                <div className="text-center text-[10px]">
                  <p>Harap bayar di Kasir</p>
                  <p className="mt-2">- SALAPP POS -</p>
                </div>
              </div>
            </div>

            {/* Tombol Aksi */}
            <div className="p-4 flex flex-col gap-2">
              <Button onClick={() => window.print()} className="w-full h-12 gap-2 text-base font-bold">
                <Receipt className="w-5 h-5" /> CETAK KERTAS
              </Button>
              <Button onClick={() => setShowTempPrint(false)} variant="outline" className="w-full h-12 text-base font-bold">
                TUTUP
              </Button>
            </div>
          </div>

          {/* Versi Cetak Khusus (Hanya muncul saat diprint) */}
          <div className="hidden print:block fixed inset-0 bg-white text-black p-0 m-0 z-[100] font-mono text-xs w-full max-w-[58mm] mx-auto">
            <div className="text-center border-b border-dashed border-black pb-2 mb-2">
              <h1 className="font-bold text-base uppercase">{user?.warungName || "KANTIN PONDOK"}</h1>
              <p className="text-[10px]">BILL SEMENTARA</p>
              <p className="text-[10px]">================================</p>
            </div>
            
            <div className="border-b border-dashed border-black pb-2 mb-2">
              {cart.map((item: any, idx: number) => (
                <div key={idx} className="mb-1">
                  <p className="font-bold">{item.name}</p>
                  <div className="flex justify-between pl-2">
                    <span>{item.quantity} x {Number(item.price || 0).toLocaleString('id-ID')}</span>
                    <span>{Number((item.quantity || 1) * (item.price || 0)).toLocaleString('id-ID')}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-between font-bold text-sm mb-4">
              <span>TOTAL SEMENTARA</span>
              <span>Rp {Number(getCartTotal() || 0).toLocaleString('id-ID')}</span>
            </div>

            <div className="text-center text-[10px]">
              <p>Harap bayar di Kasir</p>
              <p className="mt-2">- SALAPP POS -</p>
            </div>
          </div>
        </div>
        </>
      )}

      {/* MODAL TUTUP KASIR */}
      {closingModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 backdrop-blur-sm p-4 print:hidden">
          <div className="bg-card border-4 border-border w-full max-w-md flex flex-col shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] dark:shadow-[8px_8px_0px_0px_rgba(255,255,255,1)] relative">
            <button 
              onClick={() => setClosingModalOpen(false)}
              className="absolute top-4 right-4 text-muted-foreground hover:text-foreground"
            >
              <X className="w-6 h-6" />
            </button>
            <div className="p-6 border-b-4 border-border text-center">
              <h2 className="text-2xl font-black uppercase tracking-tighter mb-2">REKAP TUTUP KASIR</h2>
              <p className="font-mono text-sm">{closingData?.date || "Memuat..."}</p>
            </div>
            
            <div className="p-6 flex flex-col gap-4 bg-muted/30">
              {closingLoading ? (
                <div className="flex flex-col items-center justify-center py-8">
                  <Loader2 className="w-8 h-8 animate-spin mb-4" />
                  <p className="font-mono text-sm uppercase">Merekap Data...</p>
                </div>
              ) : closingData ? (
                <div className="space-y-4">
                  <div className="flex justify-between border-b border-dashed border-border pb-2">
                    <span className="font-mono uppercase">Total Transaksi</span>
                    <span className="font-bold">{closingData.count}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-mono uppercase">Pendapatan Tunai</span>
                    <span className="font-bold text-green-600 dark:text-green-400">Rp {closingData.totalTunai.toLocaleString('id-ID')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-mono uppercase">Pendapatan QRIS</span>
                    <span className="font-bold text-blue-600 dark:text-blue-400">Rp {closingData.totalQris.toLocaleString('id-ID')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-mono uppercase">Virtual Account</span>
                    <span className="font-bold text-orange-600 dark:text-orange-400">Rp {closingData.totalVa.toLocaleString('id-ID')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-mono uppercase">Potong Tabungan</span>
                    <span className="font-bold text-purple-600 dark:text-purple-400">Rp {closingData.totalTabungan.toLocaleString('id-ID')}</span>
                  </div>
                  <div className="flex justify-between border-t-2 border-border pt-4 mt-2">
                    <span className="font-black uppercase tracking-widest text-lg">GRAND TOTAL</span>
                    <span className="font-black text-2xl">Rp {closingData.grandTotal.toLocaleString('id-ID')}</span>
                  </div>
                </div>
              ) : (
                <p className="text-center text-muted-foreground font-mono">Gagal memuat rekap</p>
              )}

              <div className="flex flex-col sm:flex-row gap-2 mt-4 print:hidden">
                <Button 
                  className="w-full sm:flex-1 h-12 gap-2 text-sm font-bold bg-green-600 hover:bg-green-700 text-white"
                  onClick={handleExportClosingCSV}
                  disabled={closingLoading || !closingData}
                >
                  <Download className="w-4 h-4" /> EXPORT EXCEL
                </Button>
                <Button 
                  className="w-full sm:flex-1 h-12 gap-2 text-sm font-bold"
                  onClick={() => window.print()}
                  disabled={closingLoading || !closingData}
                >
                  <FileText className="w-4 h-4" /> CETAK Z-REPORT
                </Button>
              </div>

              <Button 
                variant="outline" 
                className="w-full h-12 text-base font-bold print:hidden"
                onClick={() => setClosingModalOpen(false)}
              >
                KEMBALI KE POS
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* PRINT VERSION TUTUP KASIR (Z-REPORT THERMAL FORMAT) */}
      {closingModalOpen && closingData && (
        <div className="hidden print:block fixed inset-0 bg-white text-black p-0 m-0 z-[100] font-mono text-xs w-[58mm]">
          <div className="text-center border-b border-dashed border-black pb-2 mb-2 mt-4">
            <h1 className="font-bold text-base uppercase">{user?.warungName || "KANTIN PONDOK"}</h1>
            <p className="text-[10px]">Z-REPORT (TUTUP KASIR)</p>
            <p className="text-[10px]">{closingData.date}</p>
            <p className="text-[10px]">================================</p>
          </div>
          
          <table className="w-full text-left text-[10px] mb-4">
            <tbody>
              <tr><td className="py-1">Total Trx</td><td className="text-right font-bold">{closingData.count}</td></tr>
              <tr><td className="py-1">Tunai</td><td className="text-right">Rp {closingData.totalTunai.toLocaleString('id-ID')}</td></tr>
              <tr><td className="py-1">QRIS</td><td className="text-right">Rp {closingData.totalQris.toLocaleString('id-ID')}</td></tr>
              <tr><td className="py-1">VA</td><td className="text-right">Rp {closingData.totalVa.toLocaleString('id-ID')}</td></tr>
              <tr><td className="py-1">Tabungan</td><td className="text-right">Rp {closingData.totalTabungan.toLocaleString('id-ID')}</td></tr>
              <tr><td colSpan={2} className="py-1 text-center">--------------------------------</td></tr>
              <tr><td className="py-1 font-bold">GRAND TOTAL</td><td className="text-right font-bold text-sm">Rp {closingData.grandTotal.toLocaleString('id-ID')}</td></tr>
            </tbody>
          </table>
          <div className="text-center text-[10px] mt-4">
            <p>================================</p>
            <p className="font-bold">Kasir: {user?.name || "System"}</p>
            <p>{formatDateTimeID(new Date())}</p>
            <p className="mt-4">- SALAPP POS -</p>
          </div>
        </div>
      )}

      {scannerOpen.isOpen && (
        <CameraScanner 
          onClose={() => setScannerOpen(prev => ({ ...prev, isOpen: false }))}
          onScan={(text) => {
            const target = scannerOpen.target;
            setScannerOpen({ isOpen: false, target });
            if (target === 'product') {
              setSearch(text);
              const exactProduct = products.find((p: any) => p.barcode === text);
              if (exactProduct) {
                addToCart(exactProduct);
                playBeep();
                toast.success(`${exactProduct.name} ditambahkan`);
              } else {
                playError();
                toast.error("Barcode produk tidak ditemukan");
              }
            } else if (target === 'santri') {
              setBuyerId(text);
              checkSantri(text);
            }
          }}
        />
      )}

      {/* MODAL CHECKOUT ALERT (INDUSTRIAL THEME) */}
      {checkoutAlert?.show && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-background/80 backdrop-blur-sm p-4 animate-in fade-in duration-150">
          <div className={`w-full max-w-xl border-4 flex flex-col shadow-[12px_12px_0px_0px_rgba(0,0,0,1)] dark:shadow-[12px_12px_0px_0px_rgba(255,255,255,1)] ${checkoutAlert.type === 'success' ? 'border-green-600 bg-card' : 'border-red-600 bg-card'}`}>
            <div className={`p-6 border-b-4 flex items-center justify-center gap-4 ${checkoutAlert.type === 'success' ? 'bg-green-600 border-green-600 text-white' : 'bg-red-600 border-red-600 text-white'}`}>
              {checkoutAlert.type === 'success' ? <CheckCircle2 className="w-12 h-12" /> : <X className="w-12 h-12" />}
              <h2 className="text-4xl font-black uppercase tracking-tighter leading-none">{checkoutAlert.title}</h2>
            </div>
            
            <div className="p-8 flex flex-col items-center text-center gap-6">
              {checkoutAlert.nama && (
                <div className="flex flex-col items-center w-full">
                  <span className="font-mono text-xs text-muted-foreground uppercase tracking-widest mb-2 border-b-2 border-border pb-1 w-full text-center">IDENTITAS SANTRI</span>
                  <p className="text-3xl font-black uppercase tracking-tight">{checkoutAlert.nama}</p>
                </div>
              )}
              
              <div className="flex flex-col items-center w-full mt-2">
                <span className="font-mono text-xs text-muted-foreground uppercase tracking-widest mb-2 border-b-2 border-border pb-1 w-full text-center">STATUS SALDO</span>
                <p className={`text-4xl font-mono font-bold tracking-tighter ${checkoutAlert.type === 'success' ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}>
                  {checkoutAlert.message}
                </p>
              </div>
            </div>
            
            <div className={`border-t-4 p-2 flex justify-between items-center font-mono text-[10px] uppercase ${checkoutAlert.type === 'success' ? 'border-green-600 bg-green-600/10' : 'border-red-600 bg-red-600/10'}`}>
              <span className="animate-pulse font-bold">» AUTO_CLOSING_ROUTINE_ACTIVE...</span>
              <span className="opacity-50">SYS_REV 1.0 // POS_TERMINAL</span>
            </div>
          </div>
        </div>
      )}
      {/* MODAL QUICK CEK SALDO KASIR */}
      {modalCekSaldoOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-background/80 backdrop-blur-sm p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-lg border-4 border-border bg-card shadow-[12px_12px_0px_0px_rgba(0,0,0,1)] dark:shadow-[12px_12px_0px_0px_rgba(255,255,255,1)] flex flex-col overflow-hidden">
            <div className="p-4 border-b-2 border-border bg-muted/40 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wallet className="w-5 h-5 text-emerald-600" />
                <h3 className="font-black uppercase tracking-tight text-lg">CEK SALDO KARTU</h3>
              </div>
              <Button 
                variant="ghost" 
                size="icon" 
                className="h-8 w-8 rounded-none hover:bg-destructive hover:text-destructive-foreground"
                onClick={() => setModalCekSaldoOpen(false)}
              >
                <X className="w-4 h-4" />
              </Button>
            </div>

            <div className="p-6 space-y-4">
              <div className="space-y-1">
                <label className="font-mono text-xs text-muted-foreground uppercase tracking-widest block font-bold">
                  TEMPELKAN KARTU SANTRI / ASRAMA:
                </label>
                <div className="flex gap-2">
                  <Input 
                    type="text"
                    style={{ WebkitTextSecurity: 'disc' } as any}
                    autoComplete="off"
                    autoFocus
                    placeholder="Scan RFID / Masukkan NIS..."
                    value={modalCekSaldoInput}
                    onChange={(e) => setModalCekSaldoInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleQuickCekSaldo(modalCekSaldoInput);
                    }}
                    className="font-mono text-center text-lg h-12 uppercase"
                    disabled={modalCekSaldoLoading}
                  />
                  <Button 
                    className="h-12 px-6 font-bold"
                    onClick={() => handleQuickCekSaldo(modalCekSaldoInput)}
                    disabled={modalCekSaldoLoading}
                  >
                    {modalCekSaldoLoading ? <Loader2 className="w-5 h-5 animate-spin" /> : 'CEK'}
                  </Button>
                </div>
              </div>

              {/* HASIL CEK SALDO */}
              {modalCekSaldoData.status === 'success' && (
                <div className={`p-5 border-4 rounded-xl space-y-3 ${
                  modalCekSaldoData.isKamar ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/20' : 'border-emerald-600 bg-emerald-50/50 dark:bg-emerald-950/20'
                }`}>
                  {/* Selector Tab jika Kartu Multi-Kas */}
                  {modalCekSaldoData.multiKasList && modalCekSaldoData.multiKasList.length > 1 && (
                    <div className="space-y-1.5 pb-3 border-b-2 border-border/40">
                      <div className="flex items-center justify-between text-[11px] font-mono font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                        <span className="flex items-center gap-1">
                          <Layers className="w-3.5 h-3.5" /> KARTU MULTI-KAS ({modalCekSaldoData.multiKasList.length} DOMPET KAS)
                        </span>
                        <span>Klik untuk lihat rincian</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {modalCekSaldoData.multiKasList.map(mk => {
                          const isSelected = (activeQuickCekKasNis || modalCekSaldoData.nis) === mk.nis;
                          const isItemUnlocked = quickCekUnlockedNisList.includes(mk.nis);
                          return (
                            <button
                              key={mk.nis}
                              type="button"
                              onClick={() => {
                                setActiveQuickCekKasNis(mk.nis);
                                setModalCekSaldoData(prev => ({
                                  ...prev,
                                  nama: mk.nama,
                                  nis: mk.nis,
                                  kelas: mk.kelas,
                                  saldo: mk.saldo,
                                  pin: mk.pin,
                                  isKamar: mk.isKamar,
                                  hasPin: mk.hasPin,
                                  mutasi: mk.mutasi
                                }));
                                setQuickCekPinInput("");
                                setQuickCekPinError(null);
                              }}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold font-mono transition-all flex items-center gap-1.5 ${
                                isSelected 
                                  ? 'bg-indigo-600 text-white shadow-xs scale-102 ring-2 ring-indigo-500/30' 
                                  : 'bg-background hover:bg-muted text-foreground border border-border'
                              }`}
                            >
                              {isItemUnlocked ? <Unlock className="w-3 h-3 text-emerald-400" /> : <Lock className="w-3 h-3 opacity-60" />}
                              <span>{mk.nama}</span>
                              {isItemUnlocked ? (
                                <span className="opacity-90 text-[10px] font-bold text-emerald-300">(Rp {mk.saldo.toLocaleString('id-ID')})</span>
                              ) : (
                                <span className="opacity-60 text-[10px] font-normal">(Terkunci)</span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex justify-between items-start">
                    <div>
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold font-mono uppercase tracking-wider mb-1.5 text-white bg-slate-900 dark:bg-slate-100 dark:text-slate-900">
                        {modalCekSaldoData.isKamar ? <Building2 className="w-3.5 h-3.5" /> : <CreditCard className="w-3.5 h-3.5" />}
                        {modalCekSaldoData.isKamar ? 'KARTU KAS / EKSKUL' : 'KARTU SANTRI'}
                      </div>
                      <h4 className="text-xl font-black uppercase text-foreground leading-tight">
                        {modalCekSaldoData.nama}
                      </h4>
                      <p className="font-mono text-xs text-muted-foreground mt-0.5">
                        NO: {modalCekSaldoData.nis} • {modalCekSaldoData.isKamar ? `BAGIAN: ${modalCekSaldoData.kelas || 'Asrama'}` : `KELAS: ${modalCekSaldoData.kelas || '-'}`}
                      </p>
                    </div>

                    {modalCekSaldoData.isKamar && modalCekSaldoData.hasPin && (
                      <span className="flex items-center gap-1 text-[11px] font-bold font-mono px-2 py-1 rounded bg-indigo-100 text-indigo-700 border border-indigo-200">
                        <ShieldCheck className="w-3.5 h-3.5" /> PIN AKTIF
                      </span>
                    )}
                  </div>

                  {modalCekSaldoData.isKamar && !quickCekUnlockedNisList.includes(modalCekSaldoData.nis || '') ? (
                    <div className="pt-2 border-t-2 border-border/40 text-center space-y-2.5">
                      <div className="p-3 bg-card border border-indigo-200 dark:border-indigo-800 rounded-xl space-y-2">
                        <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                          <Lock className="w-4 h-4 text-indigo-600" /> Saldo Terkunci dengan PIN
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          Masukkan PIN 6 Digit untuk melihat saldo <strong>{modalCekSaldoData.nama}</strong>:
                        </p>
                        <form onSubmit={(e) => { e.preventDefault(); handleQuickCekUnlockKas(); }} className="space-y-2">
                          <Input
                            type="password"
                            inputMode="numeric"
                            maxLength={6}
                            autoFocus
                            placeholder="••••••"
                            value={quickCekPinInput}
                            onChange={(e) => {
                              setQuickCekPinInput(e.target.value.replace(/\D/g, ''));
                              setQuickCekPinError(null);
                            }}
                            className="font-mono text-center tracking-[0.4em] text-base h-9 bg-background border-border font-bold max-w-[180px] mx-auto"
                          />
                          {quickCekPinError && (
                            <p className="text-[11px] font-semibold text-rose-600">
                              {quickCekPinError}
                            </p>
                          )}
                          <Button
                            type="submit"
                            disabled={quickCekPinInput.length < 4}
                            size="sm"
                            className="h-8 font-bold text-xs bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg px-4"
                          >
                            <Key className="w-3.5 h-3.5 mr-1" /> Buka Saldo
                          </Button>
                        </form>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="pt-2 border-t-2 border-border/40 flex justify-between items-end">
                        <div>
                          <span className="font-mono text-[11px] text-muted-foreground uppercase tracking-widest block font-bold">
                            SISA SALDO SAAT INI:
                          </span>
                          <p className={`text-3xl font-mono font-black tracking-tight ${
                            modalCekSaldoData.isKamar ? 'text-indigo-600 dark:text-indigo-400' : 'text-emerald-600 dark:text-emerald-400'
                          }`}>
                            Rp {(modalCekSaldoData.saldo || 0).toLocaleString('id-ID')}
                          </p>
                        </div>
                        {modalCekSaldoData.isKamar && (
                          <button
                            type="button"
                            onClick={() => {
                              setQuickCekUnlockedNisList(prev => prev.filter(n => n !== modalCekSaldoData.nis));
                              setQuickCekPinInput("");
                              setQuickCekPinError(null);
                            }}
                            className="text-[10px] font-mono text-muted-foreground hover:text-rose-600 underline"
                          >
                            Kunci Kembali
                          </button>
                        )}
                      </div>

                      {!modalCekSaldoData.isKamar && modalCekSaldoData.limitJajan !== undefined && (
                        <div className={`p-3 rounded-xl border-2 font-mono text-xs ${
                          modalCekSaldoData.limitJajan === 0 
                            ? 'bg-slate-100/70 border-slate-200 text-slate-700 dark:bg-slate-900/50 dark:text-slate-300'
                            : (modalCekSaldoData.sisaLimit !== null && modalCekSaldoData.sisaLimit !== undefined && modalCekSaldoData.sisaLimit <= 0)
                              ? 'bg-rose-100/80 border-rose-400 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300'
                              : 'bg-amber-100/70 border-amber-300 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200'
                        }`}>
                          <div className="flex justify-between items-center font-bold">
                            <span className="uppercase flex items-center gap-1.5">
                              <Wallet className="w-3.5 h-3.5" /> Limit Jajan ({modalCekSaldoData.periodeLabel || 'Hari Ini'}):
                            </span>
                            <span>{modalCekSaldoData.limitJajan > 0 ? `Rp ${modalCekSaldoData.limitJajan.toLocaleString('id-ID')}` : 'Bebas (Tanpa Limit)'}</span>
                          </div>
                          {modalCekSaldoData.limitJajan > 0 && (
                            <div className="flex justify-between items-center mt-2 pt-1.5 border-t border-border/40 font-bold">
                              <span>Sisa Limit Tersedia:</span>
                              <span className={`text-sm ${
                                (modalCekSaldoData.sisaLimit !== null && modalCekSaldoData.sisaLimit !== undefined && modalCekSaldoData.sisaLimit <= 0)
                                  ? 'text-rose-600 dark:text-rose-400 font-black'
                                  : 'text-emerald-700 dark:text-emerald-400 font-black'
                              }`}>
                                {(modalCekSaldoData.sisaLimit !== null && modalCekSaldoData.sisaLimit !== undefined && modalCekSaldoData.sisaLimit <= 0)
                                  ? 'HABIS (Rp 0)'
                                  : `Rp ${(modalCekSaldoData.sisaLimit || 0).toLocaleString('id-ID')}`
                                }
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      {modalCekSaldoData.mutasi && modalCekSaldoData.mutasi.length > 0 && (
                        <div className="pt-2 border-t-2 border-border/40 space-y-1.5">
                          <div className="flex items-center gap-1 text-[10px] font-bold font-mono uppercase text-muted-foreground">
                            <History className="w-3 h-3" /> Mutasi Terakhir:
                          </div>
                          <div className="space-y-1 font-mono text-[11px]">
                            {modalCekSaldoData.mutasi.map((m, idx) => {
                              const isTarik = String(m.jenis).toLowerCase() === 'tarik';
                              return (
                                <div key={idx} className="flex justify-between items-center p-1.5 rounded bg-background/80 border border-border/60">
                                  <span className="truncate max-w-[200px] text-muted-foreground">{m.keterangan || (isTarik ? 'Belanja' : 'Setor')}</span>
                                  <span className={`font-bold shrink-0 ${isTarik ? 'text-rose-600' : 'text-emerald-600'}`}>
                                    {isTarik ? '-' : '+'} Rp {m.nominal.toLocaleString('id-ID')}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}

              {modalCekSaldoData.status === 'error' && (
                <div className="p-4 border-2 border-red-600 bg-red-500/10 rounded-xl text-center font-bold text-red-600 text-sm flex items-center justify-center gap-2">
                  <X className="w-5 h-5 shrink-0" /> {modalCekSaldoData.message}
                </div>
              )}

              {modalCekSaldoData.status === 'idle' && (
                <div className="p-6 border-2 border-dashed border-border rounded-xl text-center text-muted-foreground font-mono text-xs uppercase">
                  Silakan tempelkan kartu pada scanner RFID untuk cek saldo
                </div>
              )}
            </div>

            <div className="p-3 border-t-2 border-border bg-muted/20 flex justify-end">
              <Button 
                variant="outline" 
                onClick={() => setModalCekSaldoOpen(false)}
                className="font-bold text-xs"
              >
                TUTUP
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PILIH SUMBER DANA KAS / EKSKUL (MULTI-KAS 1 KARTU) */}
      {modalMultiKasOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-card border-4 border-foreground w-full max-w-lg p-6 rounded-2xl shadow-[8px_8px_0px_0px_rgba(0,0,0,1)] space-y-4">
            <div className="flex justify-between items-start border-b-2 border-border pb-3">
              <div>
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider mb-1 bg-indigo-600 text-white">
                  <Layers className="w-3.5 h-3.5" /> KARTU MULTI-KAS TERDETEKSI
                </div>
                <h3 className="text-xl font-black uppercase text-foreground leading-tight">
                  PILIH SUMBER DANA KAS
                </h3>
                <p className="font-mono text-xs text-muted-foreground mt-0.5">
                  1 Kartu fisik ini menampung {multiKasCandidates.length} dompet kas. Pilih sumber dana belanja:
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setModalMultiKasOpen(false)}
                className="h-8 w-8 rounded-lg"
              >
                <X className="w-5 h-5" />
              </Button>
            </div>

            <div className="p-3 bg-muted/50 rounded-xl border-2 border-border flex justify-between items-center font-mono">
              <span className="text-xs text-muted-foreground uppercase font-bold">TOTAL BELANJA SAAT INI:</span>
              <span className="text-lg font-black text-primary">Rp {getCartTotal().toLocaleString('id-ID')}</span>
            </div>

            <div className="space-y-2.5 max-h-[50vh] overflow-y-auto pr-1">
              {multiKasCandidates.map((c: any) => {
                const sld = Number(c.calculatedSaldo || 0);
                const isSufficient = sld >= getCartTotal();

                return (
                  <div
                    key={c.nis}
                    onClick={() => handleSelectMultiKasAccount(c)}
                    className={`p-4 rounded-xl border-2 transition-all cursor-pointer flex justify-between items-center gap-3 ${
                      isSufficient 
                        ? 'border-indigo-600 hover:bg-indigo-50/60 dark:hover:bg-indigo-950/30 hover:scale-[1.01]' 
                        : 'border-border bg-muted/30 opacity-75 hover:opacity-100'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div className="p-2.5 rounded-xl bg-indigo-100 text-indigo-700 dark:bg-indigo-900 dark:text-indigo-200 shrink-0">
                        <Building2 className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="font-black text-sm uppercase text-foreground flex items-center gap-2">
                          {c.nama}
                        </div>
                        <div className="font-mono text-[11px] text-muted-foreground">
                          NO: {c.nis} {c.kelas ? `• ${c.kelas}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-[10px] font-mono text-muted-foreground uppercase font-semibold">Saldo Kas</div>
                      <div className={`font-mono font-black text-base ${isSufficient ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600'}`}>
                        Rp {sld.toLocaleString('id-ID')}
                      </div>
                      {!isSufficient && (
                        <span className="text-[9px] font-mono font-bold text-rose-600 uppercase">
                          Saldo Kurang
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-2 border-t-2 border-border flex justify-end">
              <Button
                variant="outline"
                onClick={() => setModalMultiKasOpen(false)}
                className="font-bold uppercase text-xs"
              >
                Batal
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
