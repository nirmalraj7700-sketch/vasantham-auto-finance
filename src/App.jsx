
import { useEffect, useMemo, useState } from 'react'
import { supabase, supabaseConfigured } from './supabase'
import './App.css'

const localToday = () => {
  const d = new Date()
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return year + '-' + month + '-' + day
}

const emptyCustomer = {
  customer_name: '',
  mobile_number: '',
  address: '',
  loan_amount: '',
  interest_rate: ''
}

const emptyLoan = {
  customer_id: '',
  loan_amount: '',
  interest_rate: '2.5',
  tenure_count: '12',
  repayment_frequency: 'monthly',
  start_date: localToday()
}

const emptyPayment = {
  loan_id: '',
  payment_date: localToday(),
  payment_amount: '',
  interest_paid: '',
  principal_paid: '',
  notes: ''
}

const money = value =>
  `₹${Number(value || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`

const csvCell = value => {
  const text = String(value ?? '')
  return `"${text.replace(/"/g, '""')}"`
}

function downloadCSV(filename, rows) {
  if (!rows || rows.length === 0) {
    alert('No data available to download.')
    return
  }

  const csv = '\uFEFF' + rows
    .map(row => row.map(csvCell).join(','))
    .join('\r\n')

  const blob = new Blob([csv], {
    type: 'text/csv;charset=utf-8;'
  })

  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')

  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)

  URL.revokeObjectURL(url)
}

function App() {
  const [session, setSession] = useState(null)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [customers, setCustomers] = useState([])
  const [loans, setLoans] = useState([])
  const [payments, setPayments] = useState([])
  const [customerForm, setCustomerForm] = useState(emptyCustomer)
  const [loanForm, setLoanForm] = useState(emptyLoan)
  const [paymentForm, setPaymentForm] = useState(emptyPayment)
  const [status, setStatus] = useState('')
  const [loading, setLoading] = useState(false)
  const [reportPeriod, setReportPeriod] = useState('monthly')
  const [editingPayment, setEditingPayment] = useState(null)

  const role = session?.user?.app_metadata?.role

  useEffect(() => {
    if (!supabaseConfigured || !supabase) return

    supabase.auth.getSession().then(({ data }) => {
      setSession(data?.session ?? null)
    })

    const { data: listener } = supabase.auth.onAuthStateChange(
      (_event, newSession) => setSession(newSession)
    )

    return () => listener.subscription.unsubscribe()
  }, [])

  async function loadCustomers() {
    const { data, error } = await supabase
      .from('customers')
      .select('*')
      .order('created_at', { ascending: false })

    if (error) {
      setStatus(`Customer loading failed: ${error.message}`)
      return
    }

    setCustomers(data || [])
  }

  async function loadLoans() {
    const { data, error } = await supabase
      .from('loans')
      .select('*')
      .order('created_at', { ascending: false })

    if (error) {
      setStatus(`Loan loading failed: ${error.message}`)
      return
    }

    setLoans(data || [])
  }

  async function loadPayments() {
    const { data, error } = await supabase
      .from('loan_payments')
      .select('*')
      .order('payment_date', { ascending: false })
      .order('created_at', { ascending: false })

    if (error) {
      setStatus(`Payment loading failed: ${error.message}`)
      return
    }

    setPayments(data || [])
  }

  useEffect(() => {
    if (session && ['admin', 'staff'].includes(role)) {
      loadCustomers()
      loadLoans()
      loadPayments()
    } else {
      setCustomers([])
      setLoans([])
      setPayments([])
    }
  }, [session, role])

  async function handleLogin(e) {
    e.preventDefault()
    setLoading(true)
    setStatus('Signing in...')

    const { data, error } = await supabase.auth.signInWithPassword({
      email,
      password
    })

    if (error) {
      setStatus(`Login failed: ${error.message}`)
    } else if (!['admin', 'staff'].includes(data.user?.app_metadata?.role)) {
      await supabase.auth.signOut()
      setStatus('Access denied.')
    }

    setLoading(false)
  }

  async function handleAddCustomer(e) {
    e.preventDefault()
    setLoading(true)
    setStatus('Saving customer...')

    const newCustomer = {
      customer_name: customerForm.customer_name.trim(),
      mobile_number: customerForm.mobile_number.trim(),
      address: customerForm.address.trim(),
      loan_amount: Number(customerForm.loan_amount),
      interest_rate: Number(customerForm.interest_rate)
    }

    const { error } = await supabase
      .from('customers')
      .insert([newCustomer])

    if (error) {
      setStatus(`Customer save failed: ${error.message}`)
    } else {
      setCustomerForm(emptyCustomer)
      setStatus('Customer added successfully!')
      await loadCustomers()
    }

    setLoading(false)
  }

  function calculateLoan() {
    const amount = Number(loanForm.loan_amount) || 0
    const rate = Number(loanForm.interest_rate) || 0
    const months = Number(loanForm.tenure_count) || 0

    const monthlyInterest = amount * rate / 100
    const totalInterest = monthlyInterest * months
    const totalPayable = amount + totalInterest

    const start = new Date(`${loanForm.start_date}T00:00:00`)
    const end = new Date(start)
    const originalDay = start.getDate()

    end.setDate(1)
    end.setMonth(end.getMonth() + months)

    const lastDay = new Date(
      end.getFullYear(),
      end.getMonth() + 1,
      0
    ).getDate()

    end.setDate(Math.min(originalDay, lastDay))

    const days = Math.max(
      1,
      Math.ceil((end - start) / 86400000)
    )

    let installments = months

    if (loanForm.repayment_frequency === 'weekly') {
      installments = Math.ceil(days / 7)
    }

    if (loanForm.repayment_frequency === 'daily') {
      installments = days
    }

    return {
      monthlyInterest,
      totalInterest,
      totalPayable,
      installmentAmount: installments > 0
        ? totalPayable / installments
        : 0,
      endDate: `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`,
      installments
    }
  }

  const calculation = calculateLoan()

  const reportData = useMemo(() => {
    const totalLoanGiven = loans.reduce(
      (sum, loan) => sum + Number(loan.loan_amount || 0),
      0
    )

    const totalInterest = loans.reduce(
      (sum, loan) =>
        sum +
        Number(loan.loan_amount || 0) *
        Number(loan.interest_rate || 0) / 100 *
        Number(loan.tenure_count || 0),
      0
    )

    const totalInterestCollected = payments.reduce(
      (sum, p) => sum + Number(p.interest_paid || 0),
      0
    )

    const totalPrincipalCollected = payments.reduce(
      (sum, p) => sum + Number(p.principal_paid || 0),
      0
    )

    const outstandingInterest = Math.max(
      0,
      totalInterest - totalInterestCollected
    )

    const outstandingPrincipal = Math.max(
      0,
      totalLoanGiven - totalPrincipalCollected
    )

    const today = new Date()

    const todayText = [
      today.getFullYear(),
      String(today.getMonth() + 1).padStart(2, '0'),
      String(today.getDate()).padStart(2, '0')
    ].join('-')

    const startOfWeek = new Date(today)
    const day = startOfWeek.getDay()

    startOfWeek.setDate(
      today.getDate() - (day === 0 ? 6 : day - 1)
    )

    const weekStart = [
      startOfWeek.getFullYear(),
      String(startOfWeek.getMonth() + 1).padStart(2, '0'),
      String(startOfWeek.getDate()).padStart(2, '0')
    ].join('-')

    const monthStart = `${today.getFullYear()}-${String(
      today.getMonth() + 1
    ).padStart(2, '0')}-01`

    const filteredPayments = payments.filter(p => {
      if (reportPeriod === 'daily') {
        return p.payment_date === todayText
      }

      if (reportPeriod === 'weekly') {
        return (
          p.payment_date >= weekStart &&
          p.payment_date <= todayText
        )
      }

      return (
        p.payment_date >= monthStart &&
        p.payment_date <= todayText
      )
    })

    const periodCollection = filteredPayments.reduce(
      (sum, p) => sum + Number(p.payment_amount || 0),
      0
    )

    const customerReports = customers.map(customer => {
      const customerLoans = loans.filter(
        l => l.customer_id === customer.id
      )

      const customerPayments = payments.filter(
        p => p.customer_id === customer.id
      )

      const principal = customerLoans.reduce(
        (sum, l) => sum + Number(l.loan_amount || 0),
        0
      )

      const interest = customerLoans.reduce(
        (sum, l) =>
          sum +
          Number(l.loan_amount || 0) *
          Number(l.interest_rate || 0) / 100 *
          Number(l.tenure_count || 0),
        0
      )

      const paid = customerPayments.reduce(
        (sum, p) => sum + Number(p.payment_amount || 0),
        0
      )

      return {
        id: customer.id,
        name: customer.customer_name,
        loanCount: customerLoans.length,
        principal,
        paid,
        outstanding: Math.max(
          0,
          principal + interest - paid
        )
      }
    }).filter(c => c.loanCount > 0)

    return {
      totalLoanGiven,
      totalInterest,
      totalInterestCollected,
      totalPrincipalCollected,
      outstandingInterest,
      outstandingPrincipal,
      periodCollection,
      filteredPayments,
      customerReports
    }
  }, [loans, payments, customers, reportPeriod])

  // CSV DOWNLOAD FUNCTIONS

  function exportLoanSummaryCSV() {
    const rows = [
      ['Loan Summary', 'Amount'],
      ['Total Loans', loans.length],
      ['Total Loan Given', reportData.totalLoanGiven],
      ['Total Interest', reportData.totalInterest],
      ['Interest Collected', reportData.totalInterestCollected],
      ['Principal Collected', reportData.totalPrincipalCollected],
      ['Outstanding Interest', reportData.outstandingInterest],
      ['Outstanding Principal', reportData.outstandingPrincipal],
      [
        'Total Outstanding',
        reportData.outstandingInterest + reportData.outstandingPrincipal
      ]
    ]

    downloadCSV('Vasantham_Loan_Summary.csv', rows)
  }

  function exportCollectionCSV() {
    const periodName = {
      daily: 'Today',
      weekly: 'This Week',
      monthly: 'This Month'
    }[reportPeriod]

    const rows = [
      ['Collection Report', periodName],
      ['Date', 'Customer', 'Payment Amount', 'Interest Paid', 'Principal Paid', 'Notes']
    ]

    reportData.filteredPayments.forEach(payment => {
      const customer = customers.find(
        c => c.id === payment.customer_id
      )

      rows.push([
        payment.payment_date,
        customer?.customer_name || 'Customer',
        payment.payment_amount,
        payment.interest_paid,
        payment.principal_paid,
        payment.notes || ''
      ])
    })

    rows.push([])
    rows.push(['Total Collection', reportData.periodCollection])

    downloadCSV('Vasantham_Collection_Report.csv', rows)
  }

  function exportCustomerCSV() {
    const rows = [
      ['Customer', 'Number of Loans', 'Principal', 'Collected', 'Outstanding']
    ]

    reportData.customerReports.forEach(customer => {
      rows.push([
        customer.name,
        customer.loanCount,
        customer.principal,
        customer.paid,
        customer.outstanding
      ])
    })

    downloadCSV('Vasantham_Customer_Report.csv', rows)
  }

  function exportPaymentHistoryCSV() {
    const rows = [
      ['Date', 'Customer', 'Mobile Number', 'Loan Amount', 'Payment', 'Interest Paid', 'Principal Paid', 'Notes']
    ]

    payments.forEach(payment => {
      const customer = customers.find(
        c => c.id === payment.customer_id
      )

      const loan = loans.find(
        l => l.id === payment.loan_id
      )

      rows.push([
        payment.payment_date,
        customer?.customer_name || 'Customer',
        customer?.mobile_number || '',
        loan?.loan_amount || 0,
        payment.payment_amount,
        payment.interest_paid,
        payment.principal_paid,
        payment.notes || ''
      ])
    })

    downloadCSV('Vasantham_Payment_History.csv', rows)
  }

  async function handleAddLoan(e) {
    e.preventDefault()

    if (!loanForm.customer_id) {
      setStatus('Please select a customer.')
      return
    }

    if (
      Number(loanForm.loan_amount) <= 0 ||
      Number(loanForm.interest_rate) < 0 ||
      Number(loanForm.tenure_count) <= 0
    ) {
      setStatus('Please enter valid loan details.')
      return
    }

    setLoading(true)
    setStatus('Saving loan...')

    const newLoan = {
      customer_id: loanForm.customer_id,
      loan_amount: Number(loanForm.loan_amount),
      interest_rate: Number(loanForm.interest_rate),
      interest_type: 'flat',
      repayment_frequency: loanForm.repayment_frequency,
      tenure_count: Number(loanForm.tenure_count),
      total_payable: Number(calculation.totalPayable.toFixed(2)),
      installment_amount: Number(calculation.installmentAmount.toFixed(2)),
      start_date: loanForm.start_date,
      end_date: calculation.endDate,
      status: 'active'
    }

    const { error } = await supabase
      .from('loans')
      .insert([newLoan])

    if (error) {
      setStatus(`Loan save failed: ${error.message}`)
    } else {
      setLoanForm({
        ...emptyLoan,
        start_date: localToday()
      })

      setStatus('Loan created successfully!')
      await loadLoans()
    }

    setLoading(false)
  }

  const selectedLoan = loans.find(
    loan => loan.id === paymentForm.loan_id
  )

  const selectedLoanPayments = useMemo(
    () => payments.filter(
      p => p.loan_id === paymentForm.loan_id
    ),
    [payments, paymentForm.loan_id]
  )

  const paymentBalance = useMemo(() => {
    if (!selectedLoan) {
      return {
        totalInterest: 0,
        paidInterest: 0,
        paidPrincipal: 0,
        balanceInterest: 0,
        balancePrincipal: 0,
        totalBalance: 0
      }
    }

    const totalInterest =
      Number(selectedLoan.loan_amount) *
      Number(selectedLoan.interest_rate) / 100 *
      Number(selectedLoan.tenure_count)

    const paidInterest = selectedLoanPayments.reduce(
      (sum, p) => sum + Number(p.interest_paid || 0),
      0
    )

    const paidPrincipal = selectedLoanPayments.reduce(
      (sum, p) => sum + Number(p.principal_paid || 0),
      0
    )

    const balanceInterest = Math.max(
      0,
      totalInterest - paidInterest
    )

    const balancePrincipal = Math.max(
      0,
      Number(selectedLoan.loan_amount) - paidPrincipal
    )

    return {
      totalInterest,
      paidInterest,
      paidPrincipal,
      balanceInterest,
      balancePrincipal,
      totalBalance: balanceInterest + balancePrincipal
    }
  }, [selectedLoan, selectedLoanPayments])

  async function handleAddPayment(e) {
    e.preventDefault()

    if (!selectedLoan) {
      setStatus('Please select a loan.')
      return
    }

    const amount = Number(paymentForm.payment_amount)
    const interest = Number(paymentForm.interest_paid)
    const principal = Number(paymentForm.principal_paid)

    if (
      amount <= 0 ||
      interest < 0 ||
      principal < 0 ||
      Math.abs(interest + principal - amount) > 0.009
    ) {
      setStatus(
        'Payment Amount must equal Interest Paid + Principal Paid.'
      )
      return
    }

    if (
      interest > paymentBalance.balanceInterest + 0.009 ||
      principal > paymentBalance.balancePrincipal + 0.009 ||
      amount > paymentBalance.totalBalance + 0.009
    ) {
      setStatus(
        'Payment exceeds the remaining interest or principal balance.'
      )
      return
    }

    setLoading(true)
    setStatus('Saving payment...')

    const newPayment = {
      loan_id: selectedLoan.id,
      customer_id: selectedLoan.customer_id,
      payment_date: paymentForm.payment_date,
      payment_amount: Number(amount.toFixed(2)),
      interest_paid: Number(interest.toFixed(2)),
      principal_paid: Number(principal.toFixed(2)),
      notes: paymentForm.notes.trim() || null,
      created_by: session.user.id
    }

    const { error } = await supabase
      .from('loan_payments')
      .insert([newPayment])

    if (error) {
      setStatus(`Payment save failed: ${error.message}`)
    } else {
      setPaymentForm({
        ...emptyPayment,
        payment_date: localToday()
      })

      setStatus('Payment recorded successfully!')
      await loadPayments()
    }

    setLoading(false)
  }

  async function handleUpdatePayment(e) {
    e.preventDefault()

    if (role !== 'admin' || !editingPayment) {
      setStatus('Admin access required.')
      return
    }

    const amount = Number(editingPayment.payment_amount)
    const interest = Number(editingPayment.interest_paid)
    const principal = Number(editingPayment.principal_paid)

    if (
      !editingPayment.payment_date ||
      !Number.isFinite(amount) ||
      !Number.isFinite(interest) ||
      !Number.isFinite(principal) ||
      amount <= 0 ||
      interest < 0 ||
      principal < 0 ||
      Math.abs(interest + principal - amount) > 0.009
    ) {
      setStatus(
        'Payment Amount must equal Interest Paid + Principal Paid.'
      )
      return
    }

    const loan = loans.find(
      l => l.id === editingPayment.loan_id
    )

    if (!loan) {
      setStatus('Loan not found.')
      return
    }

    const otherPayments = payments.filter(
      p =>
        p.loan_id === editingPayment.loan_id &&
        p.id !== editingPayment.id
    )

    const totalInterest =
      Number(loan.loan_amount) *
      Number(loan.interest_rate) / 100 *
      Number(loan.tenure_count)

    const paidInterest = otherPayments.reduce(
      (sum, p) => sum + Number(p.interest_paid || 0),
      0
    )

    const paidPrincipal = otherPayments.reduce(
      (sum, p) => sum + Number(p.principal_paid || 0),
      0
    )

    const balanceInterest = Math.max(
      0,
      totalInterest - paidInterest
    )

    const balancePrincipal = Math.max(
      0,
      Number(loan.loan_amount) - paidPrincipal
    )

    if (
      interest > balanceInterest + 0.009 ||
      principal > balancePrincipal + 0.009
    ) {
      setStatus(
        'Edited payment exceeds remaining loan balance.'
      )
      return
    }

    setLoading(true)
    setStatus('Updating payment...')

    const { error } = await supabase
      .from('loan_payments')
      .update({
        payment_date: editingPayment.payment_date,
        payment_amount: Number(amount.toFixed(2)),
        interest_paid: Number(interest.toFixed(2)),
        principal_paid: Number(principal.toFixed(2)),
        notes: editingPayment.notes?.trim() || null
      })
      .eq('id', editingPayment.id)

    if (error) {
      setStatus(`Payment update failed: ${error.message}`)
    } else {
      setStatus('Payment updated successfully!')
      setEditingPayment(null)
      await loadPayments()
    }

    setLoading(false)
  }

  async function handleDeletePayment(payment) {
    if (role !== 'admin') {
      setStatus('Admin access required.')
      return
    }

    const confirmed = window.confirm(
      `Delete payment of ${money(payment.payment_amount)} dated ${payment.payment_date}?`
    )

    if (!confirmed) return

    setLoading(true)
    setStatus('Deleting payment...')

    const { error } = await supabase
      .from('loan_payments')
      .delete()
      .eq('id', payment.id)

    if (error) {
      setStatus(`Payment delete failed: ${error.message}`)
    } else {
      setStatus('Payment deleted successfully!')

      if (editingPayment?.id === payment.id) {
        setEditingPayment(null)
      }

      await loadPayments()
    }

    setLoading(false)
  }

  async function handleLogout() {
    await supabase.auth.signOut()
    setSession(null)
    setCustomers([])
    setLoans([])
    setPayments([])
    setEditingPayment(null)
    setStatus('Logged out.')
  }

  if (!supabaseConfigured || !supabase) {
    return (
      <main className="finance-app">
        <h1>VASANTHAM AUTO FINANCE</h1>
        <p>Supabase settings missing. Check .env.local.</p>
      </main>
    )
  }

  if (!session) {
    return (
      <main className="finance-app">
        <section className="login-card">
          <h1>VASANTHAM AUTO FINANCE</h1>
          <h2>Admin / Staff Login</h2>

          <form onSubmit={handleLogin}>
            <label>Email</label>
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
            />

            <label>Password</label>
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
            />

            <button type="submit" disabled={loading}>
              {loading ? 'Please wait...' : 'Login'}
            </button>
          </form>

          <p>{status}</p>
        </section>
      </main>
    )
  }

  if (!['admin', 'staff'].includes(role)) {
    return (
      <main className="finance-app">
        <h2>Access Denied</h2>
        <button onClick={handleLogout}>Logout</button>
      </main>
    )
  }

  return (
    <main className="finance-app">
      <header className="dashboard-header">
        <div>
          <h1>VASANTHAM AUTO FINANCE</h1>
          <h2>
            {role === 'admin' ? 'Admin Dashboard' : 'Staff Dashboard'}
          </h2>
          <p>Welcome: {session.user.email}</p>
          <p>Role: {role.toUpperCase()}</p>
        </div>

        <button onClick={handleLogout}>Logout</button>
      </header>

      <section className="dashboard-card">
        <h2>Add New Customer</h2>

        <form onSubmit={handleAddCustomer} className="customer-form">
          <label>Customer Name</label>
          <input
            value={customerForm.customer_name}
            onChange={e => setCustomerForm({
              ...customerForm,
              customer_name: e.target.value
            })}
            required
          />

          <label>Mobile Number</label>
          <input
            type="tel"
            value={customerForm.mobile_number}
            onChange={e => setCustomerForm({
              ...customerForm,
              mobile_number: e.target.value
            })}
            required
          />

          <label>Address</label>
          <textarea
            value={customerForm.address}
            onChange={e => setCustomerForm({
              ...customerForm,
              address: e.target.value
            })}
            required
          />

          <label>Loan Amount (₹)</label>
          <input
            type="number"
            min="0.01"
            step="0.01"
            value={customerForm.loan_amount}
            onChange={e => setCustomerForm({
              ...customerForm,
              loan_amount: e.target.value
            })}
            required
          />

          <label>Interest Rate (%)</label>
          <input
            type="number"
            min="0"
            step="0.01"
            value={customerForm.interest_rate}
            onChange={e => setCustomerForm({
              ...customerForm,
              interest_rate: e.target.value
            })}
            required
          />

          <button type="submit" disabled={loading}>
            Save Customer
          </button>
        </form>
      </section>

      <section className="dashboard-card">
        <h2>Customer Management</h2>
        <h3>Total Customers: {customers.length}</h3>

        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Customer Name</th>
                <th>Mobile Number</th>
                <th>Address</th>
                <th>Loan Amount</th>
                <th>Interest Rate</th>
              </tr>
            </thead>

            <tbody>
              {customers.map(customer => (
                <tr key={customer.id}>
                  <td>{customer.customer_name}</td>
                  <td>{customer.mobile_number}</td>
                  <td>{customer.address}</td>
                  <td>{money(customer.loan_amount)}</td>
                  <td>{customer.interest_rate}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {customers.length === 0 && <p>No customers found.</p>}
      </section>

      <section className="dashboard-card">
        <h2>Create New Loan</h2>

        <form onSubmit={handleAddLoan} className="customer-form">
          <label>Select Customer</label>
          <select
            value={loanForm.customer_id}
            onChange={e => setLoanForm({
              ...loanForm,
              customer_id: e.target.value
            })}
            required
          >
            <option value="">Select Customer</option>

            {customers.map(customer => (
              <option key={customer.id} value={customer.id}>
                {customer.customer_name} - {customer.mobile_number}
              </option>
            ))}
          </select>

          <label>Loan Amount (₹)</label>
          <input
            type="number"
            min="0.01"
            step="0.01"
            value={loanForm.loan_amount}
            onChange={e => setLoanForm({
              ...loanForm,
              loan_amount: e.target.value
            })}
            required
          />

          <label>Monthly Flat Interest Rate (%)</label>
          <input
            type="number"
            min="0"
            step="0.01"
            value={loanForm.interest_rate}
            onChange={e => setLoanForm({
              ...loanForm,
              interest_rate: e.target.value
            })}
            required
          />

          <label>Loan Duration (Months)</label>
          <input
            type="number"
            min="1"
            step="1"
            value={loanForm.tenure_count}
            onChange={e => setLoanForm({
              ...loanForm,
              tenure_count: e.target.value
            })}
            required
          />

          <label>Repayment Frequency</label>
          <select
            value={loanForm.repayment_frequency}
            onChange={e => setLoanForm({
              ...loanForm,
              repayment_frequency: e.target.value
            })}
          >
            <option value="monthly">Monthly</option>
            <option value="weekly">Weekly</option>
            <option value="daily">Daily</option>
          </select>

          <label>Loan Start Date</label>
          <input
            type="date"
            value={loanForm.start_date}
            onChange={e => setLoanForm({
              ...loanForm,
              start_date: e.target.value
            })}
            required
          />

          <h3>Loan Calculation</h3>
          <p>Monthly Interest: {money(calculation.monthlyInterest)}</p>
          <p>Total Interest: {money(calculation.totalInterest)}</p>
          <p>Total Payable: {money(calculation.totalPayable)}</p>
          <p>Number of Installments: {calculation.installments}</p>
          <p>Installment Amount: {money(calculation.installmentAmount)}</p>
          <p>Loan End Date: {calculation.endDate}</p>

          <button
            type="submit"
            disabled={loading || customers.length === 0}
          >
            {loading ? 'Saving...' : 'Create Loan'}
          </button>
        </form>
      </section>

      <section className="dashboard-card">
        <h2>Loan Management</h2>
        <h3>Total Loans: {loans.length}</h3>

        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Customer</th>
                <th>Loan Amount</th>
                <th>Interest</th>
                <th>Duration</th>
                <th>Frequency</th>
                <th>Total Payable</th>
                <th>Installment</th>
                <th>Start Date</th>
                <th>Status</th>
              </tr>
            </thead>

            <tbody>
              {loans.map(loan => {
                const customer = customers.find(
                  c => c.id === loan.customer_id
                )

                return (
                  <tr key={loan.id}>
                    <td>{customer?.customer_name || 'Customer'}</td>
                    <td>{money(loan.loan_amount)}</td>
                    <td>{loan.interest_rate}%</td>
                    <td>{loan.tenure_count} months</td>
                    <td>{loan.repayment_frequency}</td>
                    <td>{money(loan.total_payable)}</td>
                    <td>{money(loan.installment_amount)}</td>
                    <td>{loan.start_date}</td>
                    <td>{loan.status}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {loans.length === 0 && <p>No loans found.</p>}
      </section>

      <section className="dashboard-card">
        <h2>Record Loan Payment</h2>

        <form onSubmit={handleAddPayment} className="customer-form">
          <label>Select Loan</label>
          <select
            value={paymentForm.loan_id}
            onChange={e => setPaymentForm({
              ...emptyPayment,
              loan_id: e.target.value,
              payment_date: localToday()
            })}
            required
          >
            <option value="">Select Loan</option>

            {loans
              .filter(loan => loan.status === 'active')
              .map(loan => {
                const customer = customers.find(
                  c => c.id === loan.customer_id
                )

                return (
                  <option key={loan.id} value={loan.id}>
                    {customer?.customer_name || 'Customer'} - {money(loan.loan_amount)} - {loan.start_date}
                  </option>
                )
              })}
          </select>

          {selectedLoan && (
            <>
              <h3>Loan Balance</h3>

              <p>
                Customer: {
                  customers.find(
                    c => c.id === selectedLoan.customer_id
                  )?.customer_name
                }
              </p>

              <p>Original Principal: {money(selectedLoan.loan_amount)}</p>
              <p>Total Interest: {money(paymentBalance.totalInterest)}</p>
              <p>Interest Already Paid: {money(paymentBalance.paidInterest)}</p>
              <p>Principal Already Paid: {money(paymentBalance.paidPrincipal)}</p>
              <p>Remaining Interest: {money(paymentBalance.balanceInterest)}</p>
              <p>Remaining Principal: {money(paymentBalance.balancePrincipal)}</p>

              <h3>Total Outstanding: {money(paymentBalance.totalBalance)}</h3>

              <label>Payment Date</label>
              <input
                type="date"
                value={paymentForm.payment_date}
                onChange={e => setPaymentForm({
                  ...paymentForm,
                  payment_date: e.target.value
                })}
                required
              />

              <label>Payment Amount (₹)</label>
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={paymentForm.payment_amount}
                onChange={e => setPaymentForm({
                  ...paymentForm,
                  payment_amount: e.target.value
                })}
                required
              />

              <label>Interest Paid (₹)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={paymentForm.interest_paid}
                onChange={e => setPaymentForm({
                  ...paymentForm,
                  interest_paid: e.target.value
                })}
                required
              />

              <label>Principal Paid (₹)</label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={paymentForm.principal_paid}
                onChange={e => setPaymentForm({
                  ...paymentForm,
                  principal_paid: e.target.value
                })}
                required
              />

              <p>
                Split Total: {money(
                  Number(paymentForm.interest_paid || 0) +
                  Number(paymentForm.principal_paid || 0)
                )}
              </p>

              <label>Notes (Optional)</label>
              <textarea
                value={paymentForm.notes}
                onChange={e => setPaymentForm({
                  ...paymentForm,
                  notes: e.target.value
                })}
              />

              <button
                type="submit"
                disabled={loading || paymentBalance.totalBalance <= 0}
              >
                {loading ? 'Saving Payment...' : 'Save Payment'}
              </button>
            </>
          )}
        </form>
      </section>

      <section className="dashboard-card">
        <h2>Payment History</h2>
        <h3>Total Payments: {payments.length}</h3>

        <button
          type="button"
          onClick={exportPaymentHistoryCSV}
          disabled={payments.length === 0}
        >
          Download Payment History CSV
        </button>

        {role === 'admin' && editingPayment && (
          <form
            onSubmit={handleUpdatePayment}
            className="customer-form"
          >
            <h3>Edit Payment</h3>

            <p>
              Customer: {
                customers.find(
                  c => c.id === editingPayment.customer_id
                )?.customer_name
              }
            </p>

            <label>Payment Date</label>
            <input
              type="date"
              value={editingPayment.payment_date}
              onChange={e => setEditingPayment({
                ...editingPayment,
                payment_date: e.target.value
              })}
              required
            />

            <label>Payment Amount (₹)</label>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={editingPayment.payment_amount}
              onChange={e => setEditingPayment({
                ...editingPayment,
                payment_amount: e.target.value
              })}
              required
            />

            <label>Interest Paid (₹)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={editingPayment.interest_paid}
              onChange={e => setEditingPayment({
                ...editingPayment,
                interest_paid: e.target.value
              })}
              required
            />

            <label>Principal Paid (₹)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={editingPayment.principal_paid}
              onChange={e => setEditingPayment({
                ...editingPayment,
                principal_paid: e.target.value
              })}
              required
            />

            <label>Notes</label>
            <textarea
              value={editingPayment.notes || ''}
              onChange={e => setEditingPayment({
                ...editingPayment,
                notes: e.target.value
              })}
            />

            <button type="submit" disabled={loading}>
              {loading ? 'Updating...' : 'Update Payment'}
            </button>

            <button
              type="button"
              onClick={() => setEditingPayment(null)}
              disabled={loading}
            >
              Cancel
            </button>
          </form>
        )}

        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Customer</th>
                <th>Loan Amount</th>
                <th>Payment</th>
                <th>Interest Paid</th>
                <th>Principal Paid</th>
                <th>Notes</th>
                {role === 'admin' && <th>Actions</th>}
              </tr>
            </thead>

            <tbody>
              {payments.map(payment => {
                const customer = customers.find(
                  c => c.id === payment.customer_id
                )

                const loan = loans.find(
                  l => l.id === payment.loan_id
                )

                return (
                  <tr key={payment.id}>
                    <td>{payment.payment_date}</td>
                    <td>{customer?.customer_name || 'Customer'}</td>
                    <td>{money(loan?.loan_amount)}</td>
                    <td>{money(payment.payment_amount)}</td>
                    <td>{money(payment.interest_paid)}</td>
                    <td>{money(payment.principal_paid)}</td>
                    <td>{payment.notes || '-'}</td>

                    {role === 'admin' && (
                      <td>
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => setEditingPayment({
                            ...payment,
                            payment_amount: String(payment.payment_amount),
                            interest_paid: String(payment.interest_paid),
                            principal_paid: String(payment.principal_paid),
                            notes: payment.notes || ''
                          })}
                        >
                          Edit
                        </button>

                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => handleDeletePayment(payment)}
                        >
                          Delete
                        </button>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>

        {payments.length === 0 && <p>No payments found.</p>}
      </section>

      <section className="dashboard-card">
        <h2>Loan Reports</h2>

        <h3>Loan Summary</h3>
        <p>Total Loans: {loans.length}</p>
        <p>Total Loan Given: {money(reportData.totalLoanGiven)}</p>
        <p>Total Interest: {money(reportData.totalInterest)}</p>
        <p>Interest Collected: {money(reportData.totalInterestCollected)}</p>
        <p>Principal Collected: {money(reportData.totalPrincipalCollected)}</p>
        <p>Outstanding Interest: {money(reportData.outstandingInterest)}</p>
        <p>Outstanding Principal: {money(reportData.outstandingPrincipal)}</p>

        <h3>
          Total Outstanding: {money(
            reportData.outstandingInterest +
            reportData.outstandingPrincipal
          )}
        </h3>

        <button
          type="button"
          onClick={exportLoanSummaryCSV}
        >
          Download Loan Summary CSV
        </button>

        <hr />

        <h3>Collection Report</h3>

        <label>Select Period</label>
        <select
          value={reportPeriod}
          onChange={e => setReportPeriod(e.target.value)}
        >
          <option value="daily">Today</option>
          <option value="weekly">This Week</option>
          <option value="monthly">This Month</option>
        </select>

        <h3>
          Collection Amount: {money(reportData.periodCollection)}
        </h3>

        <button
          type="button"
          onClick={exportCollectionCSV}
        >
          Download Collection Report CSV
        </button>

        <hr />

        <h3>Customer-wise Loan Report</h3>

        <button
          type="button"
          onClick={exportCustomerCSV}
          disabled={reportData.customerReports.length === 0}
        >
          Download Customer Report CSV
        </button>

        <div className="table-container">
          <table>
            <thead>
              <tr>
                <th>Customer</th>
                <th>Loans</th>
                <th>Principal</th>
                <th>Collected</th>
                <th>Outstanding</th>
              </tr>
            </thead>

            <tbody>
              {reportData.customerReports.map(customer => (
                <tr key={customer.id}>
                  <td>{customer.name}</td>
                  <td>{customer.loanCount}</td>
                  <td>{money(customer.principal)}</td>
                  <td>{money(customer.paid)}</td>
                  <td>{money(customer.outstanding)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {reportData.customerReports.length === 0 && (
          <p>No customer loan reports found.</p>
        )}
      </section>

      <p>{status}</p>
    </main>
  )
}

export default App
