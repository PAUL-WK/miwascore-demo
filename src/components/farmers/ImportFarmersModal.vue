<script setup>
import { ref, computed, onMounted } from 'vue'
import { X, UploadCloud, FileText, Users, CheckCircle, AlertCircle, Loader, ChevronRight } from 'lucide-vue-next'
import { useFarmerStore } from '@/stores/farmerStore'

const emit = defineEmits(['close', 'imported'])
const store = useFarmerStore()

// ── state ─────────────────────────────────────────────────────────────────
const step       = ref(1)   // 1=upload, 2=preview/confirm
const file       = ref(null)
const isDragging = ref(false)
const parsing    = ref(false)
const saving     = ref(false)
const errMsg     = ref('')
const resultMsg  = ref('')

// rows from /v1/farmers/imports/prepare (backend-validated ImportData[])
const preparedRows = ref([])
// plotNos extracted client-side, keyed by matching identifier (nationalId || phone)
const clientPlotNos = ref({})  // { identifier -> plotNo }

// ── helpers ───────────────────────────────────────────────────────────────
function parseCsvLine(line) {
  // minimal CSV parse (handles quoted fields with commas)
  const result = []
  let cur = '', inQuote = false
  for (const ch of line) {
    if (ch === '"') { inQuote = !inQuote }
    else if (ch === ',' && !inQuote) { result.push(cur.trim()); cur = '' }
    else { cur += ch }
  }
  result.push(cur.trim())
  return result
}

function parseCsvText(text) {
  const lines = text.split(/\r?\n/).filter(l => l.trim())
  if (lines.length < 2) return []
  const headers = parseCsvLine(lines[0]).map(h => h.replace(/^"|"$/g, ''))
  return lines.slice(1).map(line => {
    const vals = parseCsvLine(line)
    return Object.fromEntries(headers.map((h, i) => [h, (vals[i] || '').replace(/^"|"$/g, '')]))
  })
}

// normalise header names to snake_case keys we care about
function normalise(row) {
  const out = {}
  for (const [k, v] of Object.entries(row)) {
    const key = k.toLowerCase().replace(/[\s_-]+/g, '_')
    out[key] = v
  }
  return out
}

function extractPlotNo(norm) {
  return norm.plot_no || norm.plotno || norm.plot_number || norm.parcel_code || ''
}

function matchKey(norm) {
  return norm.national_id || norm.nationalid || norm.phone || norm.phone_number || ''
}

// ── feature lookup (for matching) ─────────────────────────────────────────
const featureByPlotNo = computed(() => {
  const map = {}
  for (const f of store.features) {
    if (f.plotNo) map[f.plotNo.trim().toLowerCase()] = f
  }
  return map
})

// ── enriched rows for preview ─────────────────────────────────────────────
const enriched = computed(() => {
  return preparedRows.value.map(row => {
    const key    = row.nationalId || row.phoneNumber || ''
    const plotNo = clientPlotNos.value[key] || ''
    const matched = plotNo ? featureByPlotNo.value[plotNo.trim().toLowerCase()] : null
    return {
      ...row,
      _plotNo:  plotNo,
      _matched: matched || null,
      _status:  !plotNo ? 'none' : matched ? 'matched' : 'unmatched',
    }
  })
})

const matchedCount   = computed(() => enriched.value.filter(r => r._status === 'matched').length)
const unmatchedCount = computed(() => enriched.value.filter(r => r._status === 'unmatched').length)
const noPlotCount    = computed(() => enriched.value.filter(r => r._status === 'none').length)

// ── file handling ─────────────────────────────────────────────────────────
function onFileInput(e) {
  const f = e.target.files?.[0]
  if (f) setFile(f)
}

function onDrop(e) {
  isDragging.value = false
  const f = e.dataTransfer.files?.[0]
  if (f) setFile(f)
}

function setFile(f) {
  if (!f.name.match(/\.(csv|xlsx?)$/i)) {
    errMsg.value = 'Please upload a CSV file.'
    return
  }
  errMsg.value = ''
  file.value = f
}

async function prepare() {
  if (!file.value) return
  parsing.value = true
  errMsg.value  = ''
  try {
    // Parse client-side first to grab the Plot No column
    const text = await file.value.text()
    const rows = parseCsvText(text).map(normalise)
    const plotMap = {}
    for (const r of rows) {
      const key    = matchKey(r)
      const plotNo = extractPlotNo(r)
      if (key) plotMap[key] = plotNo
    }
    clientPlotNos.value = plotMap

    // Backend parse + validate
    const response = await store.prepareFarmerImport(file.value)
    preparedRows.value = response?.items || []

    if (!preparedRows.value.length) {
      errMsg.value = 'No valid rows found in the file.'
      return
    }
    step.value = 2
  } catch (err) {
    errMsg.value = err.message || 'Failed to parse file.'
  } finally {
    parsing.value = false
  }
}

async function confirm() {
  saving.value = true
  errMsg.value = ''
  try {
    // Build plotAssignments keyed by nationalId or phone → feature assignment payload
    const plotAssignments = {}
    for (const row of enriched.value) {
      if (row._status === 'matched') {
        const key = row.nationalId || row.phoneNumber || ''
        if (key) {
          plotAssignments[key] = {
            featureId: row._matched.featureId,
            plotNo:    row._matched.plotNo,
            layerId:   row._matched.layerId || store.parcelsLayerId,
            isPrimary: true,
          }
        }
      }
    }
    // Save farmers only (filter out error rows)
    const validRows = preparedRows.value.filter(r => !r.errors?.length)
    const created = await store.saveFarmerImport(validRows, plotAssignments)
    resultMsg.value = `${created.length} farmer${created.length !== 1 ? 's' : ''} imported${matchedCount.value ? `, ${matchedCount.value} plot${matchedCount.value !== 1 ? 's' : ''} assigned` : ''}.`
    step.value = 3
    emit('imported', created)
  } catch (err) {
    errMsg.value = err.message || 'Import failed.'
  } finally {
    saving.value = false
  }
}

onMounted(async () => {
  if (!store.parcelsLayerId) await store.resolveOrCreateParcelsLayer()
  if (!store.features.length) await store.fetchFeatures(store.parcelsLayerId)
})
</script>

<template>
  <teleport to="body">
    <div class="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div class="bg-white rounded-xl shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col">

        <!-- Header -->
        <div class="flex items-center justify-between px-6 py-4 border-b border-gray-100 flex-shrink-0">
          <div class="flex items-center gap-2">
            <Users class="w-5 h-5 text-primary-500" />
            <h2 class="text-base font-bold text-gray-800">Import Farmers</h2>
          </div>
          <button @click="emit('close')" class="text-gray-400 hover:text-gray-600">
            <X class="w-5 h-5" />
          </button>
        </div>

        <!-- Step tabs -->
        <div class="flex border-b border-gray-100 flex-shrink-0">
          <div
            v-for="(label, i) in ['Upload CSV', 'Preview & Confirm', 'Done']"
            :key="i"
            class="flex-1 py-2.5 text-center text-sm font-semibold transition-colors"
            :class="step === i + 1
              ? 'text-primary-600 border-b-2 border-primary-500'
              : step > i + 1 ? 'text-green-600' : 'text-gray-400'"
          >
            {{ label }}
          </div>
        </div>

        <!-- Body -->
        <div class="overflow-y-auto flex-1 px-6 py-5 space-y-4">

          <!-- STEP 1: Upload -->
          <template v-if="step === 1">
            <p class="text-sm text-gray-600">
              Upload a CSV with one farmer per row. Include a <strong>Plot No</strong> column to automatically assign plots.
              Unmatched plot numbers will be skipped — farmers are still created.
            </p>

            <!-- Drop zone -->
            <div
              v-if="!file"
              class="border-2 border-dashed rounded-xl p-8 text-center transition-colors"
              :class="isDragging ? 'border-primary-400 bg-primary-50' : 'border-gray-200 hover:border-gray-300'"
              @dragover.prevent="isDragging = true"
              @dragleave="isDragging = false"
              @drop.prevent="onDrop"
            >
              <UploadCloud class="w-8 h-8 text-gray-300 mx-auto mb-2" />
              <p class="text-sm text-gray-600 font-medium">Drag & drop your CSV here</p>
              <p class="text-xs text-gray-400 mt-1 mb-3">Required columns: First Name, Last Name, Phone — optional: Plot No</p>
              <label class="cursor-pointer">
                <span class="text-sm bg-primary-500 text-white px-4 py-1.5 rounded-lg hover:bg-primary-600 font-medium">Browse File</span>
                <input type="file" class="hidden" accept=".csv" @change="onFileInput" />
              </label>
            </div>

            <!-- File selected -->
            <div v-else class="flex items-center gap-3 p-3 bg-gray-50 rounded-lg border border-gray-200">
              <FileText class="w-8 h-8 text-primary-400 flex-shrink-0" />
              <div class="flex-1 min-w-0">
                <p class="text-sm font-medium text-gray-700 truncate">{{ file.name }}</p>
                <p class="text-xs text-gray-400">{{ (file.size / 1024).toFixed(1) }} KB</p>
              </div>
              <button @click="file = null" class="text-gray-400 hover:text-gray-600 flex-shrink-0">
                <X class="w-4 h-4" />
              </button>
            </div>

            <!-- CSV column guide -->
            <div class="bg-gray-50 rounded-lg p-3 text-xs text-gray-500 space-y-1">
              <p class="font-semibold text-gray-600">Expected columns</p>
              <p>First Name, Last Name, National ID, Phone, Email, Gender, DOB, County, Sub County, Ward, Village, Bank Name, Account Number, <span class="font-semibold text-primary-600">Plot No</span></p>
            </div>

            <p v-if="errMsg" class="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{{ errMsg }}</p>
          </template>

          <!-- STEP 2: Preview -->
          <template v-else-if="step === 2">
            <!-- Summary chips -->
            <div class="flex gap-2 flex-wrap">
              <span class="text-xs bg-gray-100 text-gray-600 rounded-full px-3 py-1 font-medium">
                {{ preparedRows.length }} row{{ preparedRows.length !== 1 ? 's' : '' }} total
              </span>
              <span v-if="matchedCount" class="text-xs bg-green-100 text-green-700 rounded-full px-3 py-1 font-medium">
                {{ matchedCount }} plot{{ matchedCount !== 1 ? 's' : '' }} matched
              </span>
              <span v-if="unmatchedCount" class="text-xs bg-amber-100 text-amber-700 rounded-full px-3 py-1 font-medium">
                {{ unmatchedCount }} plotNo not found — will skip
              </span>
              <span v-if="noPlotCount" class="text-xs bg-gray-100 text-gray-500 rounded-full px-3 py-1">
                {{ noPlotCount }} no plotNo — farmer only
              </span>
            </div>

            <!-- Preview table -->
            <div class="border border-gray-100 rounded-lg overflow-hidden">
              <div class="overflow-x-auto max-h-72">
                <table class="w-full text-xs">
                  <thead class="bg-gray-50 sticky top-0">
                    <tr>
                      <th class="text-left px-3 py-2 text-gray-500 font-semibold uppercase">Name</th>
                      <th class="text-left px-3 py-2 text-gray-500 font-semibold uppercase">Phone</th>
                      <th class="text-left px-3 py-2 text-gray-500 font-semibold uppercase">Plot No</th>
                      <th class="text-left px-3 py-2 text-gray-500 font-semibold uppercase">Match</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-gray-50">
                    <tr v-for="(row, i) in enriched" :key="i" class="hover:bg-gray-50">
                      <td class="px-3 py-2 font-medium text-gray-700">{{ row.firstName }} {{ row.lastName }}</td>
                      <td class="px-3 py-2 text-gray-500">{{ row.phoneNumber || '—' }}</td>
                      <td class="px-3 py-2 font-mono">{{ row._plotNo || '—' }}</td>
                      <td class="px-3 py-2">
                        <span
                          class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium"
                          :class="{
                            'bg-green-100 text-green-700': row._status === 'matched',
                            'bg-amber-100 text-amber-600': row._status === 'unmatched',
                            'bg-gray-100 text-gray-400':   row._status === 'none',
                          }"
                        >
                          <CheckCircle v-if="row._status === 'matched'" class="w-3 h-3" />
                          <AlertCircle v-else-if="row._status === 'unmatched'" class="w-3 h-3" />
                          {{
                            row._status === 'matched'   ? 'Matched' :
                            row._status === 'unmatched' ? 'Not found' : 'No plot'
                          }}
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <p v-if="errMsg" class="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{{ errMsg }}</p>
          </template>

          <!-- STEP 3: Done -->
          <template v-else>
            <div class="py-8 text-center space-y-3">
              <CheckCircle class="w-12 h-12 text-green-500 mx-auto" />
              <p class="text-base font-bold text-gray-800">Import complete</p>
              <p class="text-sm text-gray-500">{{ resultMsg }}</p>
            </div>
          </template>

        </div>

        <!-- Footer -->
        <div class="px-6 py-4 border-t border-gray-100 flex gap-3 flex-shrink-0">
          <template v-if="step === 1">
            <button @click="emit('close')" class="flex-1 border border-gray-200 text-gray-700 text-sm font-semibold py-2 rounded-lg hover:bg-gray-50">
              Cancel
            </button>
            <button
              @click="prepare"
              :disabled="!file || parsing"
              class="flex-1 bg-primary-500 text-white text-sm font-semibold py-2 rounded-lg hover:bg-primary-600 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              <Loader v-if="parsing" class="w-4 h-4 animate-spin" />
              {{ parsing ? 'Parsing…' : 'Preview' }}
              <ChevronRight v-if="!parsing" class="w-4 h-4" />
            </button>
          </template>
          <template v-else-if="step === 2">
            <button @click="step = 1" class="flex-1 border border-gray-200 text-gray-700 text-sm font-semibold py-2 rounded-lg hover:bg-gray-50">
              ← Back
            </button>
            <button
              @click="confirm"
              :disabled="saving || !preparedRows.length"
              class="flex-1 bg-primary-500 text-white text-sm font-semibold py-2 rounded-lg hover:bg-primary-600 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              <Loader v-if="saving" class="w-4 h-4 animate-spin" />
              {{ saving ? 'Importing…' : `Import ${preparedRows.length} Farmer${preparedRows.length !== 1 ? 's' : ''}` }}
            </button>
          </template>
          <template v-else>
            <button @click="emit('close')" class="flex-1 bg-primary-500 text-white text-sm font-semibold py-2 rounded-lg hover:bg-primary-600">
              Done
            </button>
          </template>
        </div>
      </div>
    </div>
  </teleport>
</template>
